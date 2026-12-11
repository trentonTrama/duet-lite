// Whether the server is up, and how this copy is set up.
import { accessSync, constants, readFileSync } from 'node:fs';
import path from 'node:path';
import type { AppInfo, Health } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';

const PACKAGE_FILE = path.resolve(import.meta.dirname, '../../../package.json');
const { version } = JSON.parse(readFileSync(PACKAGE_FILE, 'utf8')) as { version: string };

export function health(): Health {
  return { status: 'ok', version };
}

export function appInfo(config: Config): AppInfo {
  return {
    userName: config.userName,
    dataFolder: config.dataFolder,
    defaultCwd: config.defaultCwd,
    permissionMode: config.permissionMode,
    // Looked up on every call, so installing Claude shows up without restarting duet-lite.
    isClaudeFound: findExecutable(config.claudeBin, config.searchPath) !== null,
  };
}

/** Where `bin` would run from: itself if it's a path, else the first match on `searchPath`. */
export function findExecutable(bin: string, searchPath: string): string | null {
  const candidates = bin.includes(path.sep)
    ? [path.resolve(bin)]
    : searchPath
        .split(path.delimiter)
        .filter(Boolean)
        .map((folder) => path.join(folder, bin));
  return candidates.find(isExecutable) ?? null;
}

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
