// What the runner's tests share: a database with an agent and tasks to run on, events that remember what was sent,
// and a scripted CLI for what the fake `claude` can't do, such as waiting until a test lets it finish.
import path from 'node:path';
import type { ServerEvent } from '@duet-lite/contract/types';
import { Events } from '../src/http/events.ts';
import type { ClaudeCli, CliExit, CliStart, ClaudeProcess } from '../src/runner/cli.ts';
import { testDatabase } from './database.ts';

/** The old app's stand-in for `claude`: a short, successful run. Never a real, billed one. */
export const FAKE_CLAUDE = path.resolve(
  import.meta.dirname,
  '../../../test/fixtures/fake-claude.mjs',
);

export class RecordingEvents extends Events {
  readonly sent: ServerEvent[] = [];

  override afterSave<T>(save: () => Promise<T>, eventsOf: (saved: T) => ServerEvent[]): Promise<T> {
    return super.afterSave(save, (saved) => {
      const events = eventsOf(saved);
      this.sent.push(...events);
      return events;
    });
  }
}

export async function runnerDatabase(env: Record<string, string> = {}) {
  // PATH, so the fake CLI's `#!/usr/bin/env node` finds Node, as the real one would on the user's computer.
  const made = await testDatabase({
    DUET_CLAUDE_BIN: FAKE_CLAUDE,
    PATH: process.env.PATH ?? '',
    ...env,
  });
  const agent = await made.db.agent.create({ data: { handle: 'claude', name: 'Claude' } });
  const task = (title: string) => made.db.task.create({ data: { title, cwd: made.folder } });
  return { ...made, agentId: agent.id, task };
}

/** One start of the scripted CLI: the test says what it writes and when it ends. */
export interface ScriptedRun {
  options: CliStart;
  write(event: object): void;
  exit(code?: number): void;
  /** Ends it well: a result, then exit code 0. */
  succeed(): void;
  isStopped: boolean;
}

/** A CLI whose runs wait for the test. Stopping one ends it, as a signal would. */
export function scriptedCli(): ClaudeCli & {
  runs: ScriptedRun[];
  started(count: number): Promise<void>;
} {
  const runs: ScriptedRun[] = [];
  const waiters: (() => void)[] = [];
  return {
    runs,
    async started(count) {
      while (runs.length < count) await new Promise<void>((resolve) => waiters.push(resolve));
    },
    start(options): ClaudeProcess {
      const lines: string[] = [];
      let wake: (() => void) | null = null;
      let ended = false;
      let finish!: (exit: CliExit) => void;
      const exited = new Promise<CliExit>((resolve) => (finish = resolve));
      const end = (code: number | null) => {
        if (ended) return;
        ended = true;
        wake?.();
        finish({ code, error: null });
      };
      const run: ScriptedRun = {
        options,
        isStopped: false,
        write(event) {
          lines.push(JSON.stringify(event));
          wake?.();
        },
        exit: (code = 0) => {
          end(code);
        },
        succeed() {
          run.write({ type: 'result', result: 'Done.', is_error: false, total_cost_usd: 0.01 });
          end(0);
        },
      };
      runs.push(run);
      for (const waiter of waiters.splice(0)) waiter();
      return {
        lines: (async function* () {
          for (;;) {
            const line = lines.shift();
            if (line !== undefined) yield line;
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- set by end(), while this awaits
            else if (ended) return;
            else await new Promise<void>((resolve) => (wake = resolve));
          }
        })(),
        stderr: () => '',
        stop() {
          run.isStopped = true;
          end(null);
        },
        exited,
      };
    },
  };
}

/** Waits until `check` passes: for what the runner does in the background. */
export async function eventually(
  check: () => Promise<boolean> | boolean,
  ms = 5000,
): Promise<void> {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('Timed out waiting.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
