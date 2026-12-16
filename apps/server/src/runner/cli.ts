// Starting the `claude` CLI. The only place that does: everything else goes through ClaudeCli, so tests can run
// the fake CLI (apps/server/test/fixtures/fake-claude.mjs) through DUET_CLAUDE_BIN, or a scripted one of their own.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface CliStart {
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

export interface CliExit {
  code: number | null;
  /** Why it couldn't start or run, such as the CLI not being found. */
  error: string | null;
}

export interface ClaudeProcess {
  /** Each line it writes to stdout, as it writes it. Ends when the process does. */
  lines: AsyncIterable<string>;
  /** The end of what it wrote to stderr, for when it fails. */
  stderr(): string;
  /** Asks it to stop, then makes it. */
  stop(): void;
  exited: Promise<CliExit>;
}

export interface ClaudeCli {
  start(options: CliStart): ClaudeProcess;
}

const STDERR_KEPT = 4000;
/** How long a run gets to stop after being asked, before it's killed. */
const STOP_GRACE_MS = 5000;

/** The real CLI, `bin` being a path or a name on PATH. */
export function spawnCli(bin: string): ClaudeCli {
  return {
    start({ args, cwd, env }) {
      const child = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-STDERR_KEPT);
      });
      const exited = new Promise<CliExit>((resolve) => {
        // 'error' alone when it couldn't start; 'close' after it ran, once its output is all read.
        child.once('error', (error) => {
          resolve({ code: null, error: `Couldn't run \`${bin}\`: ${error.message}` });
        });
        child.once('close', (code) => {
          resolve({ code, error: null });
        });
      });
      let killTimer: NodeJS.Timeout | undefined;
      void exited.then(() => {
        clearTimeout(killTimer);
      });
      return {
        lines: createInterface({ input: child.stdout, crlfDelay: Infinity }),
        stderr: () => stderr,
        stop() {
          // No pid: it never started. Signalling it anyway would signal pid 0, duet-lite's whole process group.
          if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null)
            return;
          child.kill('SIGTERM');
          killTimer = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
          killTimer.unref();
        },
        exited,
      };
    },
  };
}
