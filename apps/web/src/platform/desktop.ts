/**
 * What the desktop app lends the page, through its preload (apps/desktop/src/preload.cjs). It's
 * missing in a browser. It carries no token and nothing to read: only things to ask for.
 */
export interface DesktopBridge {
  /** Starts macOS Dictation in the field that has focus. False if it couldn't. */
  dictate(): Promise<boolean>;
}

/** The desktop app's bridge, or undefined in a browser. */
export const desktop = (): DesktopBridge | undefined =>
  (window as { duetDesktop?: DesktopBridge }).duetDesktop;
