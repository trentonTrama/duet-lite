// @ts-nocheck: has type errors today; remove this line once they're fixed.
// Electron shell for duet-lite: runs the server in-process, shows the UI in a window,
// and lives in the menu bar so scheduled tasks keep firing when the window is closed.
import { app, BrowserWindow, Tray, Menu, Notification, nativeImage, shell, dialog, ipcMain } from 'electron';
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
// The server's UI token (see server.js): only when this app started the server. Attached to one started
// elsewhere, the window can't approve, delete or change settings until you open the link that server printed.
let uiToken = null;
const pageUrl = (hash = '') => `${baseUrl}/${uiToken ? `?token=${uiToken}` : ''}${hash}`;
const apiHeaders = () => ({ 'content-type': 'application/json', ...(uiToken ? { 'x-duet-token': uiToken } : {}) });

function createWindow(hash = '') {
  if (win && !win.isDestroyed()) {
    if (hash) win.loadURL(pageUrl(hash));
    win.show(); win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 720, minHeight: 480,
    title: 'duet-lite',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // Centre the traffic lights in the 48px header (which is the drag region).
    trafficLightPosition: { x: 18, y: 17 },
    backgroundColor: '#fbfaf8',
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(HERE, 'preload.cjs') },
  });
  win.loadURL(pageUrl(hash));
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

// ---------- settings (userData/settings.json) ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { notify: 'all' }; // 'all' | 'scheduled' | 'off'
function loadSettings() { try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* defaults */ } }
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* ignore */ } }

// ---------- notifications & unread badge ----------
function lookingAt(taskId) {
  if (!win || win.isDestroyed() || !win.isVisible() || !win.isFocused()) return false;
  return new RegExp(`#/t/${taskId}(/|$)`).test(win.webContents.getURL());
}

function notifyRunFinished(info) {
  if (settings.notify === 'off' || !Notification.isSupported()) return;
  if (settings.notify === 'scheduled' && !info.scheduleId) return;
  if (lookingAt(info.taskId)) return; // you're already reading it
  const what = info.scheduleId ? `Scheduled run ${info.error ? 'failed' : 'finished'}: ${info.scheduleTitle || info.taskTitle}`
    : `${info.error ? 'Claude hit an error' : 'Claude replied'} · #${info.taskId}`;
  const made = info.artifacts?.length ? `\nArtifacts: ${info.artifacts.join(', ')}` : '';
  const n = new Notification({
    title: what,
    subtitle: info.scheduleId ? `#${info.taskId} ${info.taskTitle}` : info.taskTitle,
    body: `${info.snippet || '(no text)'}${made}`,
  });
  n.on('click', () => createWindow(`#/t/${info.taskId}/c/${info.commentId}`));
  n.show();
}

let badgeTimer = null;
function refreshBadge() {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(async () => {
    try {
      const tasks = await fetch(`${baseUrl}/api/tasks`).then((r) => r.json());
      const n = tasks.filter((t) => t.unread > 0).length;
      app.setBadgeCount(n);
      tray?.setTitle(n ? ` ${n}` : '');
      tray?.setToolTip(n ? `duet-lite — ${n} unread` : 'duet-lite');
    } catch { /* server restarting */ }
  }, 300);
}

// Follow the server's live event stream (works whether we started the server or attached to one).
async function followEvents() {
  for (;;) {
    try {
      const res = await fetch(`${baseUrl}/api/events`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      refreshBadge(); refreshTrayActions();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const type = /^event: (.*)$/m.exec(block)?.[1] || 'message';
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (type === 'run-finished' && data) { try { notifyRunFinished(JSON.parse(data)); } catch { /* bad event */ } }
          if (data) { refreshBadge(); refreshTrayActions(); }
        }
      }
    } catch { /* reconnect below */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// Actions for the menu-bar menu: "new TODO" ones run straight from the menu.
let trayActions = [];
async function refreshTrayActions() {
  try {
    const list = (await fetch(`${baseUrl}/api/actions`).then((r) => r.json())).filter((a) => a.where === 'new');
    if (JSON.stringify(list.map((a) => [a.id, a.icon, a.title, a.ask])) === JSON.stringify(trayActions.map((a) => [a.id, a.icon, a.title, a.ask]))) return;
    trayActions = list;
    tray?.setContextMenu(buildTrayMenu());
  } catch { /* server restarting */ }
}
async function runTrayAction(a) {
  // Actions that ask for details open the app's own dialog (voice works there).
  if (a.ask) return createWindow(`#/run/${a.id}`);
  try {
    const r = await fetch(`${baseUrl}/api/actions/${a.id}/run`, { method: 'POST', headers: apiHeaders(), body: '{}' }).then((x) => x.json());
    if (r.error) dialog.showErrorBox('Action failed', r.error);
    else if (r.task) createWindow(`#/t/${r.task}`);
  } catch (err) { dialog.showErrorBox('Action failed', String(err)); }
}

function buildTrayMenu() {
  const login = app.getLoginItemSettings();
  const notifyItem = (value, label) => ({
    label, type: 'radio', checked: settings.notify === value,
    click: () => { settings.notify = value; saveSettings(); tray.setContextMenu(buildTrayMenu()); },
  });
  return Menu.buildFromTemplate([
    { label: 'Open duet-lite', click: () => createWindow() },
    { label: 'Scheduled tasks', click: () => createWindow('#/s') },
    { type: 'separator' },
    ...trayActions.map((a) => ({ label: `${a.icon} ${a.title}${a.ask ? '…' : ''}`, click: () => runTrayAction(a) })),
    ...(trayActions.length ? [{ type: 'separator' }] : []),
    { label: 'Notify me', submenu: [
      notifyItem('all', 'When Claude replies'),
      notifyItem('scheduled', 'Only for scheduled runs'),
      notifyItem('off', 'Never'),
    ] },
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

// Voice input: macOS Dictation types into whatever field has focus (on-device; no mic permission for us).
// Same as Edit → Start Dictation… or pressing the Dictation key.
ipcMain.handle('duet:dictate', (e) => {
  if (process.platform !== 'darwin') return false;
  if (!win || e.sender !== win.webContents) return false;
  Menu.sendActionToFirstResponder('startDictation:');
  return true;
});

app.on('second-instance', () => createWindow());
app.on('activate', () => createWindow());
app.on('before-quit', () => { app.isQuitting = true; });
// Stay alive with no windows: the menu bar icon and scheduler keep running.
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  adoptShellPath();
  configureEnv();
  try {
    const { ready, UI_TOKEN } = await import('../server.js');
    const port = await ready;
    baseUrl = `http://localhost:${port}`;
    ownsServer = true;
    uiToken = UI_TOKEN;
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
  loadSettings();
  appMenu();
  createTray();
  followEvents();
  // Started hidden at login: stay in the menu bar until clicked.
  if (!app.getLoginItemSettings().wasOpenedAsHidden) createWindow();
});
