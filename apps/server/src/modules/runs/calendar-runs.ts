// Reading the calendar for a calendar sync, through a `calendar-sync` run. Claude reads it with the user's own
// connectors, as in the old app. It's a run rather than a quick call because a run is what gets a token: the
// drafts-only hook allows no connector call without one. So the runner starts it like any other, with all three
// drafts-only layers, its log and its cost; this file only says what to ask and reads the reply.
// Protected: what puts the policy into a run (CLAUDE.md).
import type { Run } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { syncPrompt } from '../../runner/meeting-prompts.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import type { Invocation } from '../../runner/work.ts';
import { agentsRepository } from '../conversations/agents.repository.ts';
import type { CalendarReader, CalendarReading } from '../meetings/calendar.ts';
import { readCalendarReply } from '../meetings/calendar-reply.ts';

/** As much of a project's brief as the old app put in the prompt. */
const BRIEF_LENGTH = 160;

/** A read waiting on its run. */
interface Waiting {
  range: { from: Date; to: Date };
  resolve(reading: CalendarReading): void;
  reject(error: Error): void;
}

export class CalendarRuns implements CalendarReader {
  private readonly config: Config;
  private readonly db: Database;
  private readonly queue: RunQueue;
  /** By run id. Kept in memory only: a run left from before duet-lite quit has no sync waiting on it. */
  private readonly waiting = new Map<number, Waiting>();

  constructor(config: Config, db: Database, queue: RunQueue) {
    this.config = config;
    this.db = db;
    this.queue = queue;
  }

  register(runner: Runner): void {
    runner.register('calendar-sync', {
      prepare: (run) => this.prepare(run),
      finish: async (run, outcome) => {
        // A failed run says why, in its own words; the runner fails the run with the same text.
        if (outcome.isError) {
          this.reject(run.id, outcome.text);
          return;
        }
        const waiting = this.waiting.get(run.id);
        if (!waiting) return;
        // Thrown on as well: a reply with no calendar in it fails the run too, so its log is where to look.
        const reading = readCalendarReply(outcome.text, await this.projectIds());
        this.waiting.delete(run.id);
        waiting.resolve(reading);
      },
      ended: (run) => {
        this.reject(run.id, endedWithout(run));
        return Promise.resolve();
      },
    });
  }

  async read(
    range: { from: Date; to: Date },
    signal: AbortSignal,
    started?: (runId: number) => Promise<void>,
  ): Promise<CalendarReading> {
    if (signal.aborted) throw new Error('Stopped.');
    const run = await this.queue.add({
      agentId: await agentsRepository(this.db).claudeId(),
      kind: 'calendar-sync',
      trigger: 'user',
    });
    // Set before anything else is awaited. The runner starts the run only after reading the queue and saving that
    // it started, both after `add` has answered, so prepare() always finds it.
    const reading = new Promise<CalendarReading>((resolve, reject) => {
      this.waiting.set(run.id, { range, resolve, reject });
    });
    const stop = () => {
      this.queue.stop(run.id).catch((error: unknown) => {
        // It had already ended: nothing to stop.
        if (!(error instanceof ApiError && error.status === 409)) report(error);
      });
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
      try {
        await started?.(run.id);
      } catch (error) {
        // No sync to read for: the run would only cost.
        stop();
        throw error;
      }
      return await reading;
    } finally {
      signal.removeEventListener('abort', stop);
      this.waiting.delete(run.id);
    }
  }

  private async prepare(run: Run): Promise<Invocation> {
    const waiting = this.waiting.get(run.id);
    if (!waiting) throw new Error('Its calendar sync ended before it could start.');
    const now = new Date();
    return {
      prompt: syncPrompt({
        from: waiting.range.from.toISOString(),
        to: waiting.range.to.toISOString(),
        now,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        projects: await this.projectLines(),
      }),
      // Nothing to add: the policy is appended to every run's system prompt by the runner.
      systemPrompt: '',
      // Where the user's own connectors are set up, as in the old app.
      cwd: this.config.defaultCwd,
      // Each sync is read afresh.
      resumeSessionId: null,
      addDirs: [],
      activity: 'Reading your calendar…',
    };
  }

  private reject(runId: number, message: string): void {
    const waiting = this.waiting.get(runId);
    if (!waiting) return;
    this.waiting.delete(runId);
    waiting.reject(new Error(message || 'Claude couldn’t read the calendar.'));
  }

  /** "OFF: Team offsite — first line of its brief", for projects that aren't done. */
  private async projectLines(): Promise<string[]> {
    const projects = await this.db.project.findMany({
      where: { status: { not: 'done' } },
      orderBy: { key: 'asc' },
      select: { key: true, title: true, brief: true },
    });
    return projects.map(({ key, title, brief }) => {
      const first = brief.trim().split('\n')[0]?.slice(0, BRIEF_LENGTH);
      return first ? `${key}: ${title} — ${first}` : `${key}: ${title}`;
    });
  }

  private async projectIds(): Promise<Map<string, number>> {
    const projects = await this.db.project.findMany({
      where: { status: { not: 'done' } },
      select: { id: true, key: true },
    });
    return new Map(projects.map(({ id, key }) => [key.toUpperCase(), id]));
  }
}

/** Why a run ended without a reading, for one that never got as far as finishing. */
function endedWithout(run: Run): string {
  if (run.status === 'stopped') return 'Stopped.';
  if (run.status === 'interrupted') return 'duet-lite closed while it ran.';
  return run.error ?? 'Claude couldn’t read the calendar.';
}

function report(error: unknown): void {
  process.stderr.write(
    `Couldn’t stop a calendar sync’s run: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}
