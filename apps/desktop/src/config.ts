// Every environment variable the desktop reads, in one place.
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

export interface DesktopConfig {
  /** Where the window points: Vite's address in development, else the backend's own. */
  webUrl: string | null;
  /** The backend's port. */
  port: number;
  /** The backend's data folder. */
  dataFolder: string;
  backend: { command: string; args: string[]; cwd: string };
}

type Env = Record<string, string | undefined>;

export function loadDesktopConfig(env: Env, userData: string, packaged: boolean): DesktopConfig {
  return {
    webUrl: parseWebUrl(env.DUET_WEB_URL, packaged),
    // PORT is for development: a packaged app ignores whatever a shell happened to export.
    port: packaged ? 4320 : parsePort(env.PORT),
    dataFolder: path.resolve(env.DUET_DATA || path.join(userData, 'data')),
    // Until the backend has a production start command (#40), the desktop runs its source with Node, as
    // `npm run dev:server` does. Node, not Electron: the backend's database driver is built for Node.
    backend: {
      command: 'node',
      args: [path.join(REPO_ROOT, 'apps/server/src/main.ts')],
      cwd: REPO_ROOT,
    },
  };
}

/** The backend's environment: the desktop's, with the login shell's PATH and where to keep its data. */
export function backendEnv(config: DesktopConfig, env: Env, searchPath: string): Env {
  return {
    ...env,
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

function parsePort(value: string | undefined): number {
  if (!value) return 4320;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535, not "${value}".`);
  }
  return port;
}
