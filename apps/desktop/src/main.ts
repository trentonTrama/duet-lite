// The desktop app: starts the backend, shows the web app in a window, and lives in the menu bar so
// schedules keep running when the window is closed. `npm run dev:desktop` runs it in development.
import { app, dialog, Menu, nativeImage, shell, Tray } from 'electron';
import { homedir } from 'node:os';
import path from 'node:path';
import { startBackend, type Backend } from './backend.ts';
import { backendEnv, loadDesktopConfig } from './config.ts';
import { appMenu, trayMenu, type MenuActions } from './menus.ts';
import { loadSettings, saveSettings } from './settings.ts';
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
  // A function, since quitting can begin while start() awaits the backend.
  const isQuitting = () => quitting;
  app.on('before-quit', () => {
    quitting = true;
  });
  // Stay alive with no window: the menu-bar icon and the schedules keep running.
  app.on('window-all-closed', () => {});

  // Stop the backend before going: quit waits for it, so it never outlives the app. Registered before
  // it starts, so quitting during a long first migration waits for the start and then stops it.
  let starting: Promise<Backend | null> = Promise.resolve(null);
  let stopped = false;
  app.on('will-quit', (event) => {
    if (stopped) return;
    event.preventDefault();
    void starting
      .catch(() => null)
      .then((backend) => backend?.stop())
      .finally(() => {
        stopped = true;
        app.quit();
      });
  });

  await app.whenReady();
  const config = loadDesktopConfig(process.env, app.getPath('userData'), app.isPackaged);
  const settingsFile = path.join(app.getPath('userData'), 'settings.json');
  const settings = loadSettings(settingsFile);

  starting = loginShellPath().then((searchPath) =>
    startBackend({
      ...config.backend,
      env: backendEnv(config, process.env, searchPath),
      port: config.port,
      log: (line) => {
        process.stdout.write(`${line}\n`);
      },
    }),
  );
  const running = await starting;
  // Quit while it started: will-quit stops it, and there's no window to make.
  if (!running || isQuitting()) return;
  running.onExit((code) => {
    if (quitting) return;
    dialog.showErrorBox('duet-lite stopped', `The backend stopped (exit code ${String(code)}).`);
    app.exit(1);
  });

  const window = new AppWindow({
    appUrl: config.webUrl ?? running.url,
    token: running.token,
    keepRunning: () => !quitting,
  });

  let tray: Tray | null = null;
  const refreshTray = () =>
    tray?.setContextMenu(Menu.buildFromTemplate(trayMenu(menuState(), actions)));
  const menuState = () => ({
    notify: settings.notify,
    openAtLogin: app.getLoginItemSettings().openAtLogin,
    dataFolder: config.dataFolder.replace(homedir(), '~'),
  });
  const actions: MenuActions = {
    open: (hash) => {
      window.show(hash);
    },
    setNotify: (notify) => {
      settings.notify = notify;
      saveSettings(settingsFile, settings);
      refreshTray();
    },
    setOpenAtLogin: (openAtLogin) => {
      app.setLoginItemSettings({ openAtLogin });
      refreshTray();
    },
    showDataFolder: () => void shell.openPath(config.dataFolder),
    hideWindow: () => {
      window.hide();
    },
    quit: () => {
      app.quit();
    },
  };

  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenu(process.platform === 'darwin', actions)));
  const icon = nativeImage.createFromPath(
    path.join(import.meta.dirname, '../assets/trayTemplate.png'),
  );
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('duet-lite');
  refreshTray();

  app.on('second-instance', () => {
    window.show();
  });
  app.on('activate', () => {
    window.show();
  });
  // Started at login: stay in the menu bar until clicked, as today.
  if (!app.getLoginItemSettings().wasOpenedAtLogin) window.show();
}
