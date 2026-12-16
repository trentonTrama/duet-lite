// Every environment variable the server reads, in one place, so nothing else touches process.env.
import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

// The old app is gone, but its data may still be on disk: `data/` when it ran from the repo, Application Support when
// it was packaged.
const OLD_DATA_FOLDERS = [
  path.join(REPO_ROOT, 'data'),
  path.join(homedir(), 'Library', 'Application Support', 'duet-lite', 'data'),
];

export interface Config {
  port: number;
  /** Where the database, documents and run logs live. */
  dataFolder: string;
  userName: string;
  /** Where Claude works when a task doesn't say. */
  defaultCwd: string;
  /** Passed to the `claude` CLI. */
  permissionMode: string;
  /** The `claude` CLI: a name to look up on PATH, or a path to it. */
  claudeBin: string;
  /** Searched for `claudeBin` when it isn't a path. */
  searchPath: string;
  /** The environment each `claude` run starts with: this one, less what would tie it to whatever started us. */
  claudeEnv: Record<string, string>;
  /** One more page that may call the API, such as Vite's in development. Never in production. */
  devOrigin: string | null;
  /** The built frontend (`apps/web` after `vite build`), served at `/`. Null when only the API runs. */
  webFolder: string | null;
  /** Stop when standard input closes: the desktop app's pipe closes if it quits or crashes, so none is left behind. */
  exitWithStdin: boolean;
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env, cwd: string = process.cwd()): Config {
  const dataFolder = path.resolve(cwd, env.DUET_DATA || path.join(REPO_ROOT, '.dev-data'));
  // The old app's data is the user's real work. The new server must never write to it, even by mistake.
  const oldFolder = OLD_DATA_FOLDERS.find((old) => isInside(dataFolder, old));
  if (oldFolder) {
    throw new Error(
      `DUET_DATA (${dataFolder}) is in the old app's data folder (${oldFolder}). Use another folder.`,
    );
  }
  return {
    port: parsePort(env.PORT),
    dataFolder,
    userName: env.DUET_USER || userInfo().username,
    defaultCwd: path.resolve(cwd, env.DUET_CWD || cwd),
    permissionMode: env.DUET_PERMISSION_MODE || 'auto',
    claudeBin: env.DUET_CLAUDE_BIN || 'claude',
    searchPath: env.PATH ?? '',
    claudeEnv: claudeEnvOf(env),
    devOrigin: parseDevOrigin(env),
    webFolder: parseWebFolder(env.DUET_WEB, cwd),
    exitWithStdin: env.DUET_EXIT_WITH_STDIN === '1',
  };
}

/** Whether `folder` is `parent` or inside it, through symlinks and whatever case the file system ignores. */
function isInside(folder: string, parent: string): boolean {
  const relative = path.relative(canonical(parent), canonical(folder));
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}

function canonical(folder: string): string {
  const real = realPath(path.resolve(folder), 0);
  return process.platform === 'darwin' || process.platform === 'win32' ? real.toLowerCase() : real;
}

// Where `folder` really is, through symlinks, even if it or its parents don't exist yet: a link to the old
// folder points there before the old app has made it. `realpathSync.native` also gives the case the file system
// stored, which matters on macOS, where `Data` and `data` are the same folder.
function realPath(folder: string, depth: number): string {
  if (depth > 40) throw new Error(`Too many symlinks in ${folder}.`);
  if (existsSync(folder)) return realpathSync.native(folder);
  const parent = path.dirname(folder);
  if (isSymlink(folder)) return realPath(path.resolve(parent, readlinkSync(folder)), depth + 1);
  if (parent === folder) return folder;
  return path.join(realPath(parent, depth + 1), path.basename(folder));
}

function isSymlink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

// A run must behave like a fresh terminal session, not inherit the state of what started the server: the Claude
// desktop app, for one, sets variables that make MCP connections non-blocking or hand sign-in to the parent.
// Nothing of duet-lite's own goes through either: a run gets only what the runner gives it.
const INHERITED_BY_ACCIDENT = /^(CLAUDE|CLAUDECODE|MCP_|ELECTRON_|DUET_)/;
// PORT is the server's own, and would point anything a run starts at duet-lite.
const NOT_INHERITED = ['DISABLE_MICROCOMPACT', 'DISABLE_AUTOUPDATER', 'PORT'];

function claudeEnvOf(env: Env): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || INHERITED_BY_ACCIDENT.test(name) || NOT_INHERITED.includes(name))
      continue;
    kept[name] = value;
  }
  return {
    ...kept,
    // Wait for MCP servers before the first turn, include claude.ai's connectors (Slack, Jira…), and keep the
    // CLI's own memory off: duet-lite's is the only one runs use.
    MCP_CONNECTION_NONBLOCKING: 'false',
    ENABLE_CLAUDEAI_MCP_SERVERS: 'true',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  };
}

function parseDevOrigin(env: Env): string | null {
  const origin = env.DUET_DEV_ORIGIN;
  // The packaged app runs with NODE_ENV=production, and lets no other page in, whatever the environment says.
  if (!origin || env.NODE_ENV === 'production') return null;
  // Only a page on this computer: allowing a remote one would undo the guard.
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) {
    throw new Error(`DUET_DEV_ORIGIN must be like http://127.0.0.1:5173, not "${origin}".`);
  }
  return origin.toLowerCase();
}

// Only when asked for: in development the frontend comes from Vite, and an old build here would be stale.
function parseWebFolder(value: string | undefined, cwd: string): string | null {
  if (!value) return null;
  const folder = path.resolve(cwd, value);
  // Checked now, so a wrong path stops the server instead of every page being a 404.
  if (!existsSync(path.join(folder, 'index.html'))) {
    throw new Error(
      `DUET_WEB (${folder}) has no index.html. Build it with npm run build -w @duet-lite/web.`,
    );
  }
  return folder;
}

function parsePort(value: string | undefined): number {
  if (!value) return 4320;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535, not "${value}".`);
  }
  // 4317 was the old app's, and a packaged copy may still run: neither must answer for the other.
  if (port === 4317) throw new Error('PORT 4317 belongs to the old app. Use another one.');
  return port;
}
