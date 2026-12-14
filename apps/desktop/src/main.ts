// The desktop app: starts the backend, shows the web app in a window, and lives in the menu bar so
// schedules keep running when the window is closed. `npm run dev:desktop` runs it in development.
import { app, dialog, Menu, nativeImage, Notification, shell, Tray } from 'electron';
import { homedir } from 'node:os';
import path from 'node:path';
import { startBackend, type Backend } from './backend.ts';
import { serveBridge } from './bridge.ts';
import { backendEnv, loadDesktopConfig } from './config.ts';
import { followEvents } from './events.ts';
import { appMenu, shortPath, trayMenu, type MenuActions } from './menus.ts';
import { notifier, type Note } from './notify.ts';
import { isPromptChange, trayPrompts, type TrayPrompt } from './prompts.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { loginShellPath } from './shellPath.ts';
import { unreadBadge } from './unread.ts';
import { AppWindow } from './window.ts';

app.setName('duet-lite');
// Its own folder, apart from the old app's (`duet-lite`): their settings and single-copy locks stay separate.
// Unless Electron's own --user-data-dir names one: with it and DUET_PORT, a second copy can be tried on
// throwaway data beside one already running, with its own settings and lock.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'duet-lite-desktop'));
}

// Started from a terminal that has since closed, writing to it fails (EIO, EPIPE) as an 'error' event,
// and an unheard one crashes the app. The log is only for whoever's watching: lose it, keep running.
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});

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

  // The menus first, so the app shows it has opened even during a long first migration. Until the
  // window exists, asking for it is remembered and done once it does.
  let window: AppWindow | null = null;
  let wanted: string | null = null;
  const show = (hash = '') => {
    if (window) window.show(hash);
    else wanted = hash;
  };
  let tray: Tray | null = null;
  // Read from the backend once it's up, and again whenever one changes.
  let prompts: TrayPrompt[] = [];
  const refreshTray = () =>
    tray?.setContextMenu(Menu.buildFromTemplate(trayMenu(menuState(), actions)));
  const menuState = () => ({
    notify: settings.notify,
    openAtLogin: app.getLoginItemSettings().openAtLogin,
    // Unpackaged, a login item would open bare Electron rather than duet-lite.
    canLaunchAtLogin: app.isPackaged,
    dataFolder: shortPath(config.dataFolder, homedir()),
    prompts,
  });
  const actions: MenuActions = {
    open: show,
    setNotify: (notify) => {
      settings.notify = notify;
      try {
        saveSettings(settingsFile, settings);
      } catch (error) {
        // Kept for this run: a settings file it can't write mustn't take the app down.
        console.error(`duet-lite couldn't save its settings: ${String(error)}`);
      }
      refreshTray();
    },
    setOpenAtLogin: (openAtLogin) => {
      app.setLoginItemSettings({ openAtLogin });
      refreshTray();
    },
    showDataFolder: () => void shell.openPath(config.dataFolder),
    hideWindow: () => {
      window?.hide();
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
    show();
  });
  app.on('activate', () => {
    show();
  });
  // Started at login: stay in the menu bar until clicked, as today.
  const atLogin = app.getLoginItemSettings().wasOpenedAtLogin;
  if (atLogin) app.dock?.hide();
  else wanted = '';

  starting = loginShellPath().then((searchPath) =>
    startBackend({
      ...config.backend,
      env: backendEnv(config, process.env, searchPath),
      port: config.port,
      log: (line) => {
        if (!process.stdout.destroyed) process.stdout.write(`${line}\n`);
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

  // The unread count on the Dock and beside the menu-bar icon, as today, kept up by the app
  // itself: started at login, the window may not open for hours.
  const refreshBadge = unreadBadge(running.url, (count) => {
    app.setBadgeCount(count);
    tray.setTitle(count ? ` ${String(count)}` : '');
    tray.setToolTip(count ? `duet-lite — ${String(count)} unread` : 'duet-lite');
  });
  const refreshPrompts = trayPrompts(running.url, (list) => {
    prompts = list;
    refreshTray();
  });
  // When Claude finishes, as today's "Notify me" says. Clicking one opens Claude's answer.
  const onRun = notifier({
    url: running.url,
    notify: () => settings.notify,
    lookingAt: (place) => window?.isShowing(place) ?? false,
    show: (note) => {
      showNote(note, show);
    },
  });
  const unfollow = followEvents(running.url, {
    open: () => {
      refreshBadge();
      refreshPrompts();
    },
    // Something saved may be a new message or one read; a run's progress reports aren't.
    message: ({ type, data }) => {
      if (type === 'changed') {
        refreshBadge();
        if (isPromptChange(data)) refreshPrompts();
      } else if (type === 'run') onRun(data);
    },
  });
  app.on('before-quit', unfollow);

  const appUrl = config.webUrl ?? running.url;
  serveBridge(new URL(appUrl).origin);
  window = new AppWindow({
    appUrl,
    token: running.token,
    keepRunning: () => !quitting,
  });
  if (wanted !== null) window.show(wanted);
}

// Each one is kept until it's clicked or gone: one that's collected loses its click.
const notes = new Set<Notification>();
function showNote(note: Note, open: (hash: string) => void): void {
  if (!Notification.isSupported()) return;
  const shown = new Notification({ title: note.title, subtitle: note.subtitle, body: note.body });
  notes.add(shown);
  shown.on('click', () => {
    notes.delete(shown);
    open(note.hash);
  });
  shown.on('close', () => {
    notes.delete(shown);
  });
  shown.show();
}
