// Electron shell for duet-lite: runs the server in-process, shows the UI in a window,
// and lives in the menu bar so scheduled tasks keep firing when the window is closed.
import { app, BrowserWindow, Tray, Menu, nativeImage, shell, dialog } from 'electron';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const PORT = Number(process.env.PORT || 4317);

// One instance only: two copies would run every schedule twice.
if (!app.requestSingleInstanceLock()) app.quit();

// GUI apps on macOS start with a bare PATH (/usr/bin:/bin…). Borrow the login shell's PATH so
// `claude`, `node`, git etc. resolve the same way they do in your terminal.
function adoptShellPath() {
  if (process.platform === 'win32') return;
  try {
    const shellBin = process.env.SHELL || '/bin/zsh';
    const out = execFileSync(shellBin, ['-ilc', 'printf "__PATH__%s__PATH__" "$PATH"'], { encoding: 'utf8', timeout: 8000 });
    const m = /__PATH__(.*)__PATH__/.exec(out);
    if (m && m[1]) process.env.PATH = m[1];
  } catch { /* keep the default PATH */ }
  const extra = [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const parts = new Set((process.env.PATH || '').split(':'));
  process.env.PATH = [...parts, ...extra.filter((p) => !parts.has(p) && fs.existsSync(p))].join(':');
}

// Where tasks live: ./data when run from the repo (`npm start`), Application Support when packaged.
function configureEnv() {
  if (!process.env.DUET_DATA) {
    process.env.DUET_DATA = app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(ROOT, 'data');
  }
  if (!process.env.DUET_CWD && app.isPackaged) process.env.DUET_CWD = os.homedir();
  process.env.PORT = String(PORT);
}

let win = null;
let tray = null;
let baseUrl = `http://localhost:${PORT}`;
let ownsServer = false;

function createWindow(hash = '') {
  if (win && !win.isDestroyed()) {
    if (hash) win.loadURL(`${baseUrl}/${hash}`);
    win.show(); win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 720, minHeight: 480,
    title: 'duet-lite',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#fbfaf8',
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadURL(`${baseUrl}/${hash}`);
  win.once('ready-to-show', () => win.show());

  // Links to the outside world open in the default browser; the window only ever shows duet-lite.
  const isLocal = (url) => url.startsWith(baseUrl);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isLocal(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });

  // Closing the window keeps the app (and the scheduler) running in the menu bar.
  win.on('close', (e) => {
    if (!app.isQuitting) { e.preventDefault(); win.hide(); if (process.platform === 'darwin') app.dock?.hide(); }
  });
  win.on('show', () => { if (process.platform === 'darwin') app.dock?.show(); });
}

function buildTrayMenu() {
  const login = app.getLoginItemSettings();
  return Menu.buildFromTemplate([
    { label: 'Open duet-lite', click: () => createWindow() },
    { label: 'Scheduled tasks', click: () => createWindow('#/s') },
    { type: 'separator' },
    { label: ownsServer ? `Running on port ${PORT}` : `Attached to existing server on ${PORT}`, enabled: false },
    { label: `Data: ${process.env.DUET_DATA.replace(os.homedir(), '~')}`, click: () => shell.openPath(process.env.DUET_DATA) },
    {
      label: 'Launch at login', type: 'checkbox', checked: login.openAtLogin,
      click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, openAsHidden: true }); tray.setContextMenu(buildTrayMenu()); },
    },
    { type: 'separator' },
    { label: 'Quit duet-lite', accelerator: 'CmdOrCtrl+Q', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(HERE, 'assets', 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('duet-lite');
  tray.setContextMenu(buildTrayMenu());
}

function appMenu() {
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Tasks', accelerator: 'CmdOrCtrl+1', click: () => createWindow('#/') },
      { label: 'Scheduled', accelerator: 'CmdOrCtrl+2', click: () => createWindow('#/s') },
      { type: 'separator' },
      { label: 'Close Window', accelerator: 'CmdOrCtrl+W', click: () => win?.hide() },
    ] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]));
}

app.on('second-instance', () => createWindow());
app.on('activate', () => createWindow());
app.on('before-quit', () => { app.isQuitting = true; });
// Stay alive with no windows: the menu bar icon and scheduler keep running.
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  adoptShellPath();
  configureEnv();
  try {
    const { ready } = await import('../server.js');
    const port = await ready;
    baseUrl = `http://localhost:${port}`;
    ownsServer = true;
  } catch (err) {
    if (err?.code !== 'EADDRINUSE') {
      dialog.showErrorBox('duet-lite could not start', String(err?.stack || err));
      app.exit(1); return;
    }
    // Something already serves this port. If it's duet-lite (e.g. `npm run server`), use it.
    try {
      const meta = await fetch(`${baseUrl}/api/meta`).then((r) => r.json());
      if (!meta?.statuses) throw new Error('not duet-lite');
      process.env.DUET_DATA = meta.dataDir;
    } catch {
      dialog.showErrorBox('Port in use', `Port ${PORT} is used by another program. Quit it or start duet-lite with PORT=<other port>.`);
      app.exit(1); return;
    }
  }
  appMenu();
  createTray();
  // Started hidden at login: stay in the menu bar until clicked.
  if (!app.getLoginItemSettings().wasOpenedAsHidden) createWindow();
});
