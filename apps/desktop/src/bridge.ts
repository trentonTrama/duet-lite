// What the page may ask of the desktop app, through the preload (preload.cjs). Each request is
// checked to come from the app's own page, never from a frame or a page that got into the window.
import { ipcMain, Menu, type IpcMainInvokeEvent } from 'electron';
import { isAppPage } from './navigation.ts';

/** Whether the request comes from the window's top frame, on the app's own origin. */
export function fromApp(event: IpcMainInvokeEvent, origin: string): boolean {
  const frame = event.senderFrame;
  return frame !== null && frame === event.sender.mainFrame && isAppPage(frame.url, origin);
}

/** Answers the page's requests. Dictation is macOS's, so elsewhere it says it couldn't. */
export function serveBridge(origin: string, platform: NodeJS.Platform = process.platform): void {
  // macOS Dictation types into whatever field has focus, on the device, with no microphone
  // permission for the app; the same as Edit → Start Dictation, as today.
  ipcMain.handle('duet:dictate', (event) => {
    if (platform !== 'darwin' || !fromApp(event, origin)) return false;
    Menu.sendActionToFirstResponder('startDictation:');
    return true;
  });
}
