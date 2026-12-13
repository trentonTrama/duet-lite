// Every environment variable the desktop reads, in one place.
import path from 'node:path';

// The repository in development; the app's Resources/app folder once packaged, which has the same layout.
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SERVER_MAIN = path.join(REPO_ROOT, 'apps/server/src/main.ts');

export interface DesktopConfig {
  /** Where the window points: Vite's address in development, else the backend's own. */
  webUrl: string | null;
  /** The backend's port. */
  port: number;
  /** The backend's data folder. */
  dataFolder: string;
  backend: { command: string; args: string[]; cwd: string; env: Env };
}

type Env = Record<string, string | undefined>;

export function loadDesktopConfig(
  env: Env,
  userData: string,
  packaged: boolean,
  execPath = process.execPath,
): DesktopConfig {
  return {
    webUrl: parseWebUrl(env.DUET_WEB_URL, packaged),
    // PORT is for development: a packaged app ignores whatever a shell happened to export, and takes
    // only its own DUET_PORT, for when something else holds 4320.
    port: parsePort(packaged ? env.DUET_PORT : env.PORT, packaged ? 'DUET_PORT' : 'PORT'),
    dataFolder: path.resolve(env.DUET_DATA || path.join(userData, 'data')),
    backend: packaged ? packagedBackend(execPath) : developmentBackend(),
  };
}

// In development, its source with the Node on PATH, as `npm run dev:server` does: the database driver
// there is built for Node.
function developmentBackend(): DesktopConfig['backend'] {
  return { command: 'node', args: [SERVER_MAIN], cwd: REPO_ROOT, env: {} };
}

// Packaged, the app is its own Node (ELECTRON_RUN_AS_NODE), with the database driver built for it by
// `npm run package:new`, and the server serves the built page itself (#40's start contract).
function packagedBackend(execPath: string): DesktopConfig['backend'] {
  return {
    command: execPath,
    args: [SERVER_MAIN],
    cwd: REPO_ROOT,
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      DUET_WEB: path.join(REPO_ROOT, 'apps/web/dist'),
    },
  };
}

/** The backend's environment: the desktop's, with the login shell's PATH and where to keep its data. */
export function backendEnv(config: DesktopConfig, env: Env, searchPath: string): Env {
  return {
    ...env,
    ...config.backend.env,
    PATH: searchPath,
    PORT: String(config.port),
    DUET_DATA: config.dataFolder,
    // Stop when the desktop's pipe closes, even if the desktop crashed (#40's start contract).
    DUET_EXIT_WITH_STDIN: '1',
    // Vite's page calls the API through its proxy, from its own origin; the backend must let that one in.
    ...(config.webUrl ? { DUET_DEV_ORIGIN: new URL(config.webUrl).origin } : {}),
  };
}

// The window shows only this page, which holds the app token, so it must be this computer's own.
function parseWebUrl(value: string | undefined, packaged: boolean): string | null {
  if (!value || packaged) return null;
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(value)) {
    throw new Error(`DUET_WEB_URL must be like http://127.0.0.1:5173, not "${value}".`);
  }
  return new URL(value).toString();
}

function parsePort(value: string | undefined, name: string): number {
  if (!value) return 4320;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`${name} must be a whole number from 1 to 65535, not "${value}".`);
  }
  return port;
}
