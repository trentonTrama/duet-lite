// Starts Claude's runs, one at a time for each task, meeting or standalone conversation, and keeps each run's
// record and log. The run table is the queue: a run is added `queued`, and starts once its place is free.
// Other modules start runs through RunQueue alone, so they never touch the CLI, and register a RunWork for each kind.
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import type { Run, RunKind, RunStatus } from '@duet-lite/contract/types';
import type { Config } from '../config.ts';
import type { Database } from '../db/database.ts';
import { ApiError } from '../http/errors.ts';
import type { Events } from '../http/events.ts';
import type { Tokens } from '../http/tokens.ts';
import { documentsWritten, folderState, runOwner } from '../modules/documents/run-documents.ts';
import * as runs from '../modules/runs/runs.repository.ts';
import { spawnCli, type ClaudeCli, type ClaudeProcess } from './cli.ts';
import { blockedTools, learnBlocked } from './safety.ts';
import { StreamReader, type Progress } from './stream.ts';
import { account } from './usage.ts';
import { cliArgs, type RunWork } from './work.ts';

/** How other modules start and stop runs. */
export interface RunQueue {
  /** Adds a run, `queued`, and starts it as soon as its task, meeting or conversation is free. */
  add(run: runs.NewRun): Promise<Run>;
  /** Starts any runs that can, such as ones added in another module's transaction, once it commits. */
  kick(): void;
  /** Stops a run, waiting or running. 409 if it has already ended. */
  stop(runId: number): Promise<Run>;
  /** Stops every run on a task, meeting or conversation, and waits for them: call it before deleting one. */
  stopAllOn(on: runs.RunsOn): Promise<void>;
  /** The CLI for a quick call (no run, token or log), which passes the drafts-only layers itself. Null once closing. */
  quickCli(): ClaudeCli | null;
}

interface Active {
  lane: string;
  claude: ClaudeProcess | null;
  /** Settles once the run has ended and its record is saved. */
  done: Promise<void>;
  /** Set when the user stops it, or duet-lite quits: how it ends. */
  endAs: Extract<RunStatus, 'stopped' | 'interrupted'> | null;
  /** Settles once the user's stop is saved, so what the run used is saved after it, not lost under it. */
  stopSaved: Promise<unknown>;
}

export interface RunnerOptions {
  config: Config;
  db: Database;
  events: Events;
  /** Each run gets its own token from here, for its calls to the API, until it ends. */
  tokens: Tokens;
  cli?: ClaudeCli;
}

export class Runner implements RunQueue {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;
  private readonly cli: ClaudeCli;
  private readonly tokens: Tokens;
  private readonly works = new Map<RunKind, RunWork>();
  private readonly active = new Map<number, Active>();
  /** Picking which runs start, one pick at a time, so two picks can't start the same run. */
  private picking: Promise<void> = Promise.resolve();
  private readonly running = new Set<Promise<void>>();
  private isClosed = false;

  constructor({ config, db, events, tokens, cli = spawnCli(config.claudeBin) }: RunnerOptions) {
    this.tokens = tokens;
    this.config = config;
    this.db = db;
    this.events = events;
    this.cli = cli;
  }

  /** What runs of `kind` do. A kind nothing has registered fails when it starts. */
  register(kind: RunKind, work: RunWork): void {
    this.works.set(kind, work);
  }

  /** What runs of `kind` do so far, so another place's runs of that kind can share it. */
  workOf(kind: RunKind): RunWork | undefined {
    return this.works.get(kind);
  }

  /** At startup: runs going when duet-lite last quit are `interrupted`, then the waiting ones start. */
  async resume(): Promise<void> {
    for (const row of await runs.listRunning(this.db)) {
      await this.save(() =>
        runs.updateRunIf(this.db, row.id, ['running'], {
          status: 'interrupted',
          activity: null,
          finishedAt: new Date(),
        }),
      );
      await this.ended(row.id);
    }
    this.kick();
  }

  async add(run: runs.NewRun): Promise<Run> {
    if (run.taskId != null && run.meetingId != null) {
      throw new ApiError(400, 'bad_request', 'A run works on a task or a meeting, not both.');
    }
    const added = await this.save(() => runs.createRun(this.db, run));
    this.kick();
    return added;
  }

  kick(): void {
    this.picking = this.picking.then(() => this.startWaiting()).catch(reportFailure);
  }

  async stop(runId: number): Promise<Run> {
    const row = await runs.findRun(this.db, runId);
    if (!row) throw new ApiError(404, 'not_found', 'That run no longer exists.');
    const active = this.active.get(runId);
    const stopping = this.save(() =>
      runs.updateRunIf(this.db, runId, ['queued', 'running'], {
        status: 'stopped',
        activity: null,
        finishedAt: new Date(),
      }),
    );
    if (active) {
      active.endAs ??= 'stopped';
      active.stopSaved = stopping.catch(() => null);
      active.claude?.stop();
    }
    const stopped = await stopping;
    if (!stopped) throw new ApiError(409, 'conflict', `That run has already ended.`);
    // One that was running ends in execute(), which says so once it has.
    if (!active) await this.ended(runId);
    return stopped;
  }

  async stopAllOn(on: runs.RunsOn): Promise<void> {
    const going: Promise<void>[] = [];
    // Waiting ones first: a running one that stops frees its place, and the next would start in it.
    const unfinished = await runs.listUnfinished(this.db, on);
    const isWaiting = (row: { status: string }) => Number(row.status === 'queued');
    for (const row of unfinished.sort((a, b) => isWaiting(b) - isWaiting(a))) {
      const active = this.active.get(row.id);
      if (active) going.push(active.done);
      await this.stop(row.id).catch((error: unknown) => {
        // Ended on its own meanwhile: nothing to stop.
        if (!(error instanceof ApiError && error.status === 409)) throw error;
      });
    }
    await Promise.allSettled(going);
  }

  quickCli(): ClaudeCli | null {
    return this.isClosed ? null : this.cli;
  }

  /** Stops every run, as `interrupted`, and starts no more: duet-lite is quitting. */
  async close(): Promise<void> {
    this.isClosed = true;
    for (const active of this.active.values()) {
      active.endAs ??= 'interrupted';
      active.claude?.stop();
    }
    await this.idle();
  }

  /** Waits until no run is starting or running. For tests, and for closing. */
  async idle(): Promise<void> {
    for (;;) {
      await this.picking;
      if (this.running.size === 0) return;
      await Promise.allSettled([...this.running]);
    }
  }

  private async startWaiting(): Promise<void> {
    if (this.isClosed) return;
    const busy = new Set([...this.active.values()].map((active) => active.lane));
    for (const row of await runs.listQueued(this.db)) {
      const lane = laneOf(row);
      if (busy.has(lane)) continue;
      busy.add(lane);
      // Taken before anything awaits, so the next pick sees this lane as busy.
      const none = Promise.resolve();
      const active: Active = { lane, claude: null, endAs: null, done: none, stopSaved: none };
      this.active.set(row.id, active);
      const going = this.execute(row.id)
        .catch(reportFailure)
        .finally(() => {
          this.active.delete(row.id);
          this.running.delete(going);
          this.kick();
        });
      active.done = going;
      this.running.add(going);
    }
  }

  private async execute(runId: number): Promise<void> {
    const active = this.active.get(runId);
    if (!active) return;
    const logPath = path.join('runs', `${runId}.log`);
    const started = await this.save(() =>
      runs.updateRunIf(this.db, runId, ['queued'], {
        status: 'running',
        activity: 'Starting…',
        startedAt: new Date(),
        logPath,
      }),
    );
    // Stopped while it waited.
    if (!started) {
      await this.ended(runId);
      return;
    }
    // What its folder held before it began, to tell which documents it wrote.
    const owner = runOwner(started);
    const folderBefore = folderState(this.config.dataFolder, owner);
    let log: WriteStream | null = null;
    const closeLog = async () => {
      const open = log;
      log = null;
      if (open) await new Promise<void>((resolve) => open.end(resolve));
    };
    // Read through a function: stop() and close() change it while this awaits, which TypeScript can't see.
    const endAs = () => active.endAs;
    let recorded: runs.RunChange = {};
    try {
      const work = this.works.get(started.kind);
      if (!work) throw new Error(`duet-lite can’t do “${started.kind}” runs yet.`);
      const invocation = await work.prepare(started);
      const stoppedEarly = endAs();
      if (stoppedEarly) {
        await this.end(runId, stoppedEarly, {});
        return;
      }
      await this.save(() =>
        runs.updateRunIf(this.db, runId, ['running'], { activity: invocation.activity }),
      );
      mkdirSync(path.join(this.config.dataFolder, 'runs'), { recursive: true });
      log = createWriteStream(path.join(this.config.dataFolder, logPath), { flags: 'a' });
      log.on('error', () => {
        // A log that can't be written doesn't stop the run: its record still says how it went.
      });
      const claude = this.cli.start({
        args: cliArgs(this.config, invocation, await blockedTools(this.db)),
        cwd: invocation.cwd,
        // The run's own token, which its prompts' API calls send. Only through the environment, never in a
        // prompt or an argument, so it stays out of logs and transcripts. The app's token is never here.
        // DUET_API is where the drafts-only hook asks about each connector call.
        env: {
          ...this.config.claudeEnv,
          DUET_API: `http://127.0.0.1:${String(this.config.port)}`,
          DUET_RUN_TOKEN: this.tokens.startRun(runId),
        },
      });
      active.claude = claude;
      if (endAs()) claude.stop();

      const reader = new StreamReader();
      let progress: Promise<unknown> = Promise.resolve();
      for await (const line of claude.lines) {
        log.write(`${line}\n`);
        const read = reader.read(line);
        const { tools } = read;
        if (tools)
          progress = progress.then(() => learnBlocked(this.db, tools)).catch(reportFailure);
        const change = changeOf(read);
        // Caught here: nothing awaits this chain until Claude exits, and an unhandled failure would stop the server.
        if (change)
          progress = progress.then(() => this.progress(runId, change)).catch(reportFailure);
      }
      const exit = await claude.exited;
      const stderr = claude.stderr();
      if (stderr) log.write(`\n[stderr]\n${stderr}\n`);
      await progress;
      // Before the run ends, so the app reading its log on hearing that gets all of it.
      await closeLog();
      const outcome = reader.finish(exit, stderr);
      // What the session's last runs left the CLI holding, to take away from what this one says.
      const resumed = invocation.resumeSessionId;
      const earlier = resumed ? await runs.recentCliTotals(this.db, resumed, runId) : [];
      const { counted, cliTotals, costUsd } = outcome;
      recorded = {
        sessionId: outcome.sessionId,
        ...account(counted, cliTotals, costUsd, earlier, resumed !== null),
        contextTokens: outcome.contextTokens,
        // Not knowing what it wrote mustn't fail a run that worked.
        changedDocumentIds: await documentsWritten(
          this.config,
          this.db,
          this.events,
          owner,
          folderBefore,
        ).catch((error: unknown) => {
          reportFailure(error);
          return [];
        }),
      };
      if (endAs()) {
        await this.endStopped(runId, active, recorded);
        return;
      }
      const current = runs.toRun(await this.db.run.findUniqueOrThrow({ where: { id: runId } }));
      await work.finish?.(current, outcome);
      await this.end(runId, outcome.isError ? 'failed' : 'done', {
        ...recorded,
        error: outcome.isError ? outcome.text || 'The run failed.' : null,
      });
    } catch (error) {
      await closeLog();
      // It keeps what it used, even failing after Claude was done: the session's next run goes by it.
      if (endAs()) {
        await this.endStopped(runId, active, recorded);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      await this.end(runId, 'failed', { ...recorded, error: message });
    } finally {
      // Whatever happened, the run's token stops working once the run has.
      this.tokens.endRun(runId);
      await closeLog();
      await this.ended(runId);
    }
  }

  /** Tells the run's work it has ended, for what must happen however it ended. */
  private async ended(runId: number): Promise<void> {
    const row = await runs.findRun(this.db, runId);
    const work = row && this.works.get(row.kind as RunKind);
    if (row && work?.ended) await work.ended(runs.toRun(row)).catch(reportFailure);
  }

  private async progress(runId: number, change: runs.RunChange): Promise<void> {
    await this.save(() => runs.updateRunIf(this.db, runId, ['running'], change));
  }

  /** Ends a run stopped by the user or by duet-lite closing, once the stop is saved. */
  private async endStopped(runId: number, active: Active, change: runs.RunChange): Promise<void> {
    await active.stopSaved;
    await this.end(runId, active.endAs ?? 'stopped', change);
  }

  /** Ends a run. One the user already stopped keeps when that was, and gets what it used and cost. */
  private async end(runId: number, status: RunStatus, change: runs.RunChange): Promise<void> {
    if (status === 'stopped') {
      await this.save(() => runs.updateRunIf(this.db, runId, ['stopped'], change));
      return;
    }
    const ended = await this.save(() =>
      runs.updateRunIf(this.db, runId, ['running'], {
        ...change,
        status,
        activity: null,
        finishedAt: new Date(),
      }),
    );
    // Stopped as it finished: it stays stopped, but keeps its session and cost, so the next run can resume it.
    if (!ended) {
      const { sessionId, costUsd, usage, resume, cliTotals, contextTokens } = change;
      const kept = { sessionId, costUsd, usage, resume, cliTotals, contextTokens };
      await this.save(() => runs.updateRunIf(this.db, runId, ['stopped'], kept));
    }
  }

  /** Saves a change to a run, then tells the app, carrying the run as it now is. */
  private save<T extends Run | null>(change: () => Promise<T>): Promise<T> {
    return this.events.afterSave(change, (run) => (run ? [{ type: 'run', run }] : []));
  }
}

/** Where a run works: one run at a time there. A run on a task in a conversation is the task's. */
function laneOf(run: {
  id: number;
  taskId: number | null;
  meetingId: number | null;
  conversationId: number | null;
}): string {
  if (run.taskId !== null) return `task:${run.taskId}`;
  if (run.meetingId !== null) return `meeting:${run.meetingId}`;
  if (run.conversationId !== null) return `conversation:${run.conversationId}`;
  // A schedule's run before it has made its task has nowhere else to wait.
  return `run:${run.id}`;
}

// The runner works in the background, so a failure has no request to answer: it goes to the server's output.
function reportFailure(error: unknown): void {
  process.stderr.write(
    `The runner failed: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}

function changeOf(progress: Progress): runs.RunChange | null {
  const change: runs.RunChange = {};
  if (progress.activity !== undefined) change.activity = progress.activity;
  if (progress.sessionId !== undefined) change.sessionId = progress.sessionId;
  if (progress.environment !== undefined) change.environment = progress.environment;
  return Object.keys(change).length > 0 ? change : null;
}
