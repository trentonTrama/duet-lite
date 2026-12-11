// Every environment variable the server reads, in one place, so nothing else touches process.env.
import { userInfo } from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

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
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env, cwd: string = process.cwd()): Config {
  const dataFolder = path.resolve(cwd, env.DUET_DATA || path.join(REPO_ROOT, '.dev-data'));
  // The old app's data is the user's real work. The new server must never write to it, even by mistake: the
  // importer reads it some other way.
  if (dataFolder === path.join(REPO_ROOT, 'data')) {
    throw new Error(`DUET_DATA is the old app's data folder (${dataFolder}). Use another folder.`);
  }
  return {
    port: parsePort(env.PORT),
    dataFolder,
    userName: env.DUET_USER || userInfo().username,
    defaultCwd: path.resolve(cwd, env.DUET_CWD || cwd),
    permissionMode: env.DUET_PERMISSION_MODE || 'auto',
    claudeBin: env.DUET_CLAUDE_BIN || 'claude',
    searchPath: env.PATH ?? '',
  };
}

function parsePort(value: string | undefined): number {
  if (!value) return 4320;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535, not "${value}".`);
  }
  // 4317 is the old app's: running both at once must not let one answer for the other.
  if (port === 4317) throw new Error('PORT 4317 belongs to the old app. Use another one.');
  return port;
}
