// `npm run dev:desktop`: the desktop app in development, with Vite for the page and the real backend
// on throwaway data. Claude is the fake CLI, so nothing here starts a real, billed run.
// `npm run dev:desktop -- --live`: the real `claude`, so runs are real and billed, and the data kept in
// .dev-data/ (or DUET_DATA), shared with `npm run dev:server`.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const web = path.join(root, 'apps/web');
const desktop = path.join(root, 'apps/desktop');
// Vite's port: 5173 unless WEB_PORT says otherwise.
const webPort = process.env.WEB_PORT ?? '5173';
const viteUrl = `http://127.0.0.1:${webPort}`;
// The backend's port: 4320 unless PORT says otherwise, say when another checkout's backend holds it.
const port = process.env.PORT ?? '4320';

const live = process.argv.includes('--live');

let data: string;
if (live) {
  data = path.resolve(process.env.DUET_DATA || path.join(root, '.dev-data'));
  console.log(`Live: real, billed Claude runs, with data kept in ${data}`);
} else {
  const throwaway = mkdtempSync(path.join(tmpdir(), 'duet-desktop-'));
  data = throwaway;
  console.log(`Throwaway data in ${data}`);
  // Once every child is gone (they keep this process alive until then), so nothing still writes to it.
  process.on('exit', () => {
    rmSync(throwaway, { recursive: true, force: true });
  });
}

// Each child leads its own process group, so stopping reaches Vite and Electron themselves, not
// just the npx wrappers that started them.
const children: ChildProcess[] = [];
const start = (command: string, args: string[], cwd: string, env: Record<string, string>) => {
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    detached: true,
    env: { ...process.env, ...env },
  });
  children.push(child);
  // A child stopped by a signal was stopped on purpose; one that exits by itself ends the rest.
  child.on('exit', (code, signal) => {
    stop(signal ? 0 : (code ?? 1));
  });
  return child;
};

let stopping = false;
// A function, since a signal can change it while this script awaits.
const stopped = () => stopping;
const stop = (code: number) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.pid !== undefined && child.exitCode === null) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    }
  }
  process.exitCode = code;
};
process.on('SIGINT', () => {
  stop(0);
});
process.on('SIGTERM', () => {
  stop(0);
});

// Something already answering there isn't our Vite: waiting on it would open the window on the wrong page.
if (await answers(viteUrl)) {
  console.error(
    `Something already answers on ${viteUrl}. Stop it, or pick another port with WEB_PORT.`,
  );
  process.exit(1);
}
start('npx', ['vite', '--port', webPort], web, { DUET_API_URL: `http://127.0.0.1:${port}` });
await waitFor(viteUrl);
if (!stopped()) {
  start('npx', ['electron', desktop], root, {
    DUET_WEB_URL: viteUrl,
    PORT: port,
    DUET_DATA: data,
    // Live, runs work where DUET_CWD says, else the backend's default. Otherwise in the throwaway folder,
    // with the tests' fake `claude`, which answers "Done (fake run)." and costs nothing.
    ...(live
      ? {}
      : {
          DUET_CWD: data,
          DUET_CLAUDE_BIN: path.join(root, 'apps/server/test/fixtures/fake-claude.mjs'),
        }),
  });
}

async function waitFor(url: string): Promise<void> {
  for (let tries = 0; tries < 120 && !stopped(); tries++) {
    if (await answers(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!stopped()) {
    console.error(`Vite didn't start on ${url}.`);
    stop(1);
  }
}

function answers(url: string): Promise<boolean> {
  return fetch(url).then(
    (response) => response.ok,
    () => false,
  );
}
