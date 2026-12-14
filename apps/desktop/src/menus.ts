// The menu-bar menu and the app menu, as plain templates so they can be tested without Electron.
// Wording and shortcuts are today's (electron/main.js), with Actions renamed Prompts.
import type { MenuItemConstructorOptions } from 'electron';
import type { TrayPrompt } from './prompts.ts';
import type { Notify } from './settings.ts';

export interface MenuState {
  notify: Notify;
  openAtLogin: boolean;
  /** Whether a login item would open duet-lite: only once packaged. */
  canLaunchAtLogin: boolean;
  /** The backend's data folder, as shown: `~` for the home folder. */
  dataFolder: string;
  /** The prompts that make a new TODO, run straight from the menu as today. */
  prompts: TrayPrompt[];
}

export interface MenuActions {
  /** Shows the window at `hash`, such as `#/s`. */
  open: (hash?: string) => void;
  setNotify: (notify: Notify) => void;
  setOpenAtLogin: (open: boolean) => void;
  showDataFolder: () => void;
  hideWindow: () => void;
  quit: () => void;
}

/** `folder` as shown in a menu: `~` for the home folder, only at the start. */
export function shortPath(folder: string, home: string): string {
  if (folder === home) return '~';
  return folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
}

export function trayMenu(state: MenuState, actions: MenuActions): MenuItemConstructorOptions[] {
  const notifyItem = (value: Notify, label: string): MenuItemConstructorOptions => ({
    label,
    type: 'radio',
    checked: state.notify === value,
    click: () => {
      actions.setNotify(value);
    },
  });
  return [
    {
      label: 'Open duet-lite',
      click: () => {
        actions.open();
      },
    },
    {
      label: 'Scheduled tasks',
      click: () => {
        actions.open('#/s');
      },
    },
    {
      label: 'Prompts',
      click: () => {
        actions.open('#/prompts');
      },
    },
    { type: 'separator' },
    // One that asks first shows … as today: its question opens in the window.
    ...state.prompts.map((prompt): MenuItemConstructorOptions => ({
      label: `${prompt.icon} ${prompt.title}${prompt.asks ? '…' : ''}`.trim(),
      click: () => {
        actions.open(`#/run/${String(prompt.id)}`);
      },
    })),
    ...(state.prompts.length ? [{ type: 'separator' } as const] : []),
    {
      label: 'Notify me',
      submenu: [
        notifyItem('all', 'When Claude replies'),
        notifyItem('scheduled', 'Only for scheduled runs'),
        notifyItem('off', 'Never'),
      ],
    },
    { type: 'separator' },
    {
      label: `Data: ${state.dataFolder}`,
      click: () => {
        actions.showDataFolder();
      },
    },
    {
      label: 'Launch at login',
      type: 'checkbox',
      checked: state.openAtLogin,
      enabled: state.canLaunchAtLogin,
      click: (item) => {
        actions.setOpenAtLogin(item.checked);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit duet-lite',
      accelerator: 'CmdOrCtrl+Q',
      click: () => {
        actions.quit();
      },
    },
  ];
}

export function appMenu(isMac: boolean, actions: MenuActions): MenuItemConstructorOptions[] {
  return [
    ...(isMac ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'TODOs',
          accelerator: 'CmdOrCtrl+1',
          click: () => {
            actions.open('#/');
          },
        },
        {
          label: 'Scheduled',
          accelerator: 'CmdOrCtrl+2',
          click: () => {
            actions.open('#/s');
          },
        },
        { type: 'separator' },
        {
          label: 'Close Window',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            actions.hideWindow();
          },
        },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
}
