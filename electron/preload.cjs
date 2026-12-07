// The only bridge from the page to the app: start macOS Dictation in the focused field.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('duet', {
  dictate: () => ipcRenderer.invoke('duet:dictate'),
});
