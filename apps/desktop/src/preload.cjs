// The one bridge from the page to the desktop app, read by apps/web/src/platform/desktop.ts. It
// lends things to ask for and nothing to read: no token, no Node, no file. A sandboxed preload,
// so CommonJS and only `electron`.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('duetDesktop', {
  /** Starts macOS Dictation in the field that has focus. */
  dictate: () => ipcRenderer.invoke('duet:dictate'),
});
