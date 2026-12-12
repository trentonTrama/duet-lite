// The desktop app: starts the backend and shows the web app in a window. Closing the window keeps
// it running, so schedules keep firing. `npm run dev:desktop` runs it in development.
import { app, dialog } from 'electron';
import path from 'node:path';
import { startBackend } from './backend.ts';
import { backendEnv, loadDesktopConfig } from './config.ts';
import { loginShellPath } from './shellPath.ts';
import { AppWindow } from './window.ts';

app.setName('duet-lite');
// Its own folder, apart from the old app's (`duet-lite`): their settings and single-copy locks stay separate.
app.setPath('userData', path.join(app.getPath('appData'), 'duet-lite-desktop'));

// One copy only: two would start two backends, and run every schedule twice.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  void start().catch((error: unknown) => {
    dialog.showErrorBox('duet-lite could not start', String(error));
    app.exit(1);
  });
}

async function start(): Promise<void> {
  let quitting = false;
  app.on('before-quit', () => {
    quitting = true;
  });
  // Stay alive with no window: the schedules keep running. The menu-bar icon brings it back (next PR).
  app.on('window-all-closed', () => {});

  await app.whenReady();
  const config = loadDesktopConfig(process.env, app.getPath('userData'), app.isPackaged);

  const running = await startBackend({
    ...config.backend,
    env: backendEnv(config, process.env, await loginShellPath()),
    port: config.port,
    log: (line) => {
      process.stdout.write(`${line}\n`);
    },
  });
  running.onExit((code) => {
    if (quitting) return;
    dialog.showErrorBox('duet-lite stopped', `The backend stopped (exit code ${String(code)}).`);
    app.exit(1);
  });
  // Stop the backend before going: quit waits for it, so it never outlives the app.
  let stopped = false;
  app.on('will-quit', (event) => {
    if (stopped) return;
    event.preventDefault();
    void running.stop().finally(() => {
      stopped = true;
      app.quit();
    });
  });

  const window = new AppWindow({
    appUrl: config.webUrl ?? running.url,
    token: running.token,
    keepRunning: () => !quitting,
  });

  app.on('second-instance', () => {
    window.show();
  });
  app.on('activate', () => {
    window.show();
  });
  window.show();
}
