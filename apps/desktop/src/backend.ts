// Starts the backend as its own process and stops it with the app. Its own process, so a crash or a
// long database migration in it never freezes the window, and the backend can be built for Node
// rather than for Electron.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface BackendOptions {
  command: string;
  args: string[];
  cwd: string;
  /** The backend's whole environment. Never put the app token in it: runs can read the environment. */
  env: Record<string, string | undefined>;
  port: number;
  /** How long to wait for it to listen, which includes migrating the database. */
  startTimeoutMs?: number;
  /** Where its output goes. Never given the token line. */
  log?: (line: string) => void;
}

export interface Backend {
  /** Where it listens: this computer only. */
  url: string;
  /** The app token. Only the window gets it, on the first page it opens. Never log it. */
  token: string;
  /** Stops it: politely, then by force. */
  stop(): Promise<void>;
  /** Called if it stops by itself. */
  onExit(listener: (code: number | null) => void): void;
}

// The backend prints one of these once it listens, to its terminal and never to its log
// (apps/server/src/main.ts): the token today, or the link to open with it once #40's start command lands.
const TOKEN_LINE = /^App token \(X-Duet-Token\)[^:]*: ([0-9a-f]{32,})\s*$/;
const OPEN_LINE = /^Open duet-lite: (http:\/\/127\.0\.0\.1:\d+\/\S*)\s*$/;

/** The app token, and where to open the app if the line says, if `line` is the one that carries it. */
export function tokenIn(line: string): { token: string; origin: string | null } | null {
  const token = TOKEN_LINE.exec(line)?.[1];
  if (token) return { token, origin: null };
  const link = OPEN_LINE.exec(line)?.[1];
  if (!link) return null;
  const url = new URL(link);
  const fromLink = url.searchParams.get('token');
  return fromLink && /^[0-9a-f]{32,}$/.test(fromLink)
    ? { token: fromLink, origin: url.origin }
    : null;
}
const STOP_GRACE_MS = 5000;

export function startBackend(options: BackendOptions): Promise<Backend> {
  const { command, args, cwd, env, port, startTimeoutMs = 60_000, log = () => {} } = options;
  // stdin stays open and unused: with DUET_EXIT_WITH_STDIN the backend stops itself when it closes, so it
  // never outlives a desktop app that crashed.
  const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const exitListeners: ((code: number | null) => void)[] = [];
  const recent: string[] = [];
  let stopping = false;

  // 'close', not 'exit': it comes once the output is all read, so a failure carries the backend's last words.
  const exited = new Promise<number | null>((resolve) => {
    child.once('close', (code) => {
      resolve(code);
      if (!stopping) for (const listener of exitListeners) listener(code);
    });
  });

  const stop = async () => {
    stopping = true;
    // Never started (no pid), or already gone.
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    const forced = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
    await exited;
    clearTimeout(forced);
  };

  // Once known, the token is blanked in everything passed on: a request log can carry the `?token=` page.
  let secret: string | null = null;
  const remember = (raw: string) => {
    const line = secret ? raw.replaceAll(secret, '<app token>') : raw;
    recent.push(line);
    if (recent.length > 20) recent.shift();
    log(line);
  };
  createInterface({ input: child.stderr }).on('line', remember);

  return new Promise<Backend>((resolve, reject) => {
    let found = false;
    let failed = false;
    const fail = (why: string) => {
      if (found || failed) return;
      failed = true;
      clearTimeout(timer);
      void stop().then(() => {
        reject(new Error([why, ...recent].join('\n')));
      });
    };
    const timer = setTimeout(() => {
      fail(`The backend didn't start within ${startTimeoutMs / 1000} seconds.`);
    }, startTimeoutMs);
    child.once('error', (error) => {
      fail(`Couldn't start the backend (${command}): ${error.message}`);
    });
    void exited.then((code) => {
      fail(`The backend stopped as it started (exit code ${String(code)}).`);
    });

    createInterface({ input: child.stdout }).on('line', (line) => {
      const given = found ? null : tokenIn(line);
      if (!given) {
        remember(line);
        return;
      }
      found = true;
      secret = given.token;
      clearTimeout(timer);
      resolve({
        // Where the backend says it listens, when it says.
        url: given.origin ?? `http://127.0.0.1:${port}`,
        token: given.token,
        stop,
        onExit: (listener) => exitListeners.push(listener),
      });
    });
  });
}
