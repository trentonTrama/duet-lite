// The one window. It shows the web app and nothing else, since that page holds the app token:
// no Node, its own isolated world, and every way off the app's origin closed. Its one preload
// (preload.cjs) lends only requests, such as dictation, and nothing to read.
import { app, BrowserWindow, shell, type Session, type WebContents } from 'electron';
import path from 'node:path';
import { firstPage, isAppPage, laterPage, opensOutside, showsPlace } from './navigation.ts';

export interface AppWindowOptions {
  /** The web app: the backend's own address, or Vite's in development. */
  appUrl: string;
  token: string;
  /** Whether closing should only hide it, so the app keeps running in the menu bar. */
  keepRunning(): boolean;
}

export class AppWindow {
  #window: BrowserWindow | null = null;
  readonly #options: AppWindowOptions;
  readonly #origin: string;

  constructor(options: AppWindowOptions) {
    this.#options = options;
    this.#origin = new URL(options.appUrl).origin;
  }

  /** Shows the window, at `hash` if given, making it the first time. */
  show(hash = ''): void {
    const existing = this.#window;
    if (existing && !existing.isDestroyed()) {
      if (hash) open(existing, laterPage(this.#options.appUrl, hash));
      existing.show();
      existing.focus();
      return;
    }
    const window = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 720,
      minHeight: 480,
      title: 'duet-lite',
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        preload: path.join(import.meta.dirname, 'preload.cjs'),
        webviewTag: false,
        // Electron's default, said out loud: the same-origin policy stays on.
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    this.#window = window;
    lockDown(window.webContents, this.#origin);
    window.once('ready-to-show', () => {
      window.show();
    });
    window.on('close', (event) => {
      if (!this.#options.keepRunning()) return;
      event.preventDefault();
      window.hide();
    });
    // With the window hidden, the app lives in the menu bar only, as today.
    window.on('hide', () => {
      app.dock?.hide();
    });
    window.on('show', () => {
      void app.dock?.show();
    });
    open(window, firstPage(this.#options.appUrl, this.#options.token, hash));
  }

  hide(): void {
    this.#window?.hide();
  }

  /** Whether it's in front showing `place`, a page such as `#/t/12`, or one under it. */
  isShowing(place: string): boolean {
    const window = this.#window;
    if (!window || window.isDestroyed() || !window.isVisible() || !window.isFocused()) return false;
    return showsPlace(window.webContents.getURL(), place);
  }
}

// A page that fails to load still shows the window, with Chromium's error page, rather than an app
// that seems not to start. The error is logged without its URL, which can carry the token.
function open(window: BrowserWindow, url: string): void {
  window.loadURL(url).catch((error: unknown) => {
    const code = (error as { code?: unknown } | null)?.code;
    console.error(
      `duet-lite couldn't load its page (${typeof code === 'string' ? code : 'unknown error'}).`,
    );
    if (!window.isDestroyed()) window.show();
  });
}

/** Keeps `contents` on the app's own pages, and sends every other link to the default browser. */
export function lockDown(contents: WebContents, origin: string): void {
  const leave = (url: string) => {
    if (opensOutside(url)) void shell.openExternal(url);
  };
  // New windows: never inside the app. A link with target=_blank opens in the browser instead.
  contents.setWindowOpenHandler(({ url }) => {
    leave(url);
    return { action: 'deny' };
  });
  const stayHome = (event: { preventDefault(): void }, url: string) => {
    if (isAppPage(url, origin)) return;
    event.preventDefault();
    leave(url);
  };
  contents.on('will-navigate', stayHome);
  contents.on('will-redirect', stayHome);
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  denyPermissions(contents.session, origin);
}

// Nothing the page could ask the browser for: camera, microphone, location, notifications... The desktop
// does those itself (macOS Dictation and notifications). Copying text is the one thing the app needs.
function denyPermissions(session: Session, origin: string): void {
  const allowed = (permission: string, requestingOrigin: string) =>
    permission === 'clipboard-sanitized-write' && requestingOrigin === origin;
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(allowed(permission, isAppPage(details.requestingUrl, origin) ? origin : ''));
  });
  session.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
    allowed(permission, requestingOrigin),
  );
}
