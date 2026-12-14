import type { MenuItemConstructorOptions } from 'electron';
import { expect, test, vi } from 'vitest';
import { appMenu, shortPath, trayMenu, type MenuActions } from '../src/menus.ts';

const actions = (): MenuActions => ({
  open: vi.fn(),
  setNotify: vi.fn(),
  setOpenAtLogin: vi.fn(),
  showDataFolder: vi.fn(),
  hideWindow: vi.fn(),
  quit: vi.fn(),
});
const state = {
  notify: 'scheduled' as const,
  openAtLogin: true,
  canLaunchAtLogin: true,
  dataFolder: '~/duet',
  prompts: [],
};

const find = (items: MenuItemConstructorOptions[], label: string): MenuItemConstructorOptions => {
  for (const item of items) {
    if (item.label === label) return item;
    if (Array.isArray(item.submenu)) {
      const inner = item.submenu.find((sub) => sub.label === label);
      if (inner) return inner;
    }
  }
  throw new Error(`No menu item "${label}"`);
};
const click = (item: MenuItemConstructorOptions, checked = false) => {
  (item.click as (item: { checked: boolean }) => void)({ checked });
};

test('the menu-bar menu has today’s items, with Actions now Prompts', () => {
  const labels = trayMenu(state, actions()).map((item) => item.label ?? item.type);
  expect(labels).toEqual([
    'Open duet-lite',
    'Scheduled tasks',
    'Prompts',
    'separator',
    'Notify me',
    'separator',
    'Data: ~/duet',
    'Launch at login',
    'separator',
    'Quit duet-lite',
  ]);
});

test('each item does what it says', () => {
  const act = actions();
  const menu = trayMenu(state, act);
  click(find(menu, 'Open duet-lite'));
  click(find(menu, 'Scheduled tasks'));
  click(find(menu, 'Prompts'));
  expect(vi.mocked(act.open).mock.calls).toEqual([[], ['#/s'], ['#/prompts']]);
  click(find(menu, 'Data: ~/duet'));
  expect(act.showDataFolder).toHaveBeenCalled();
  click(find(menu, 'Launch at login'), false);
  expect(act.setOpenAtLogin).toHaveBeenCalledWith(false);
  click(find(menu, 'Quit duet-lite'));
  expect(act.quit).toHaveBeenCalled();
});

test('the prompts that make a new TODO run from the menu, … for one that asks first', () => {
  const act = actions();
  const prompts = [
    { id: 1, icon: '📝', title: 'After a meeting', asks: true },
    { id: 4, icon: '☀️', title: 'Plan my day', asks: false },
  ];
  const menu = trayMenu({ ...state, prompts }, act);
  expect(menu.slice(2, 7).map((item) => item.label ?? item.type)).toEqual([
    'Prompts',
    'separator',
    '📝 After a meeting…',
    '☀️ Plan my day',
    'separator',
  ]);
  click(find(menu, '📝 After a meeting…'));
  click(find(menu, '☀️ Plan my day'));
  expect(vi.mocked(act.open).mock.calls).toEqual([['#/run/1'], ['#/run/4']]);
});

test('Notify me shows the current choice and changes it', () => {
  const act = actions();
  const menu = trayMenu(state, act);
  expect(find(menu, 'Only for scheduled runs').checked).toBe(true);
  expect(find(menu, 'When Claude replies').checked).toBe(false);
  expect(find(menu, 'Launch at login').checked).toBe(true);
  click(find(menu, 'Never'));
  expect(act.setNotify).toHaveBeenCalledWith('off');
});

test('the app menu keeps today’s shortcuts', () => {
  const act = actions();
  const menu = appMenu(true, act);
  expect(menu[0]).toEqual({ role: 'appMenu' });
  expect(find(menu, 'TODOs').accelerator).toBe('CmdOrCtrl+1');
  expect(find(menu, 'Scheduled').accelerator).toBe('CmdOrCtrl+2');
  click(find(menu, 'Close Window'));
  expect(act.hideWindow).toHaveBeenCalled();
  expect(appMenu(false, act).some((item) => item.role === 'appMenu')).toBe(false);
});

test('Launch at login is off limits until the app is packaged', () => {
  const menu = (canLaunchAtLogin: boolean) => trayMenu({ ...state, canLaunchAtLogin }, actions());
  expect(find(menu(false), 'Launch at login').enabled).toBe(false);
  expect(find(menu(true), 'Launch at login').enabled).toBe(true);
});

test('the data folder shows ~ only for the home folder itself', () => {
  expect(shortPath('/Users/al/duet', '/Users/al')).toBe('~/duet');
  expect(shortPath('/Users/al', '/Users/al')).toBe('~');
  expect(shortPath('/Users/alex/duet', '/Users/al')).toBe('/Users/alex/duet');
  expect(shortPath('/Volumes/x/Users/al/duet', '/Users/al')).toBe('/Volumes/x/Users/al/duet');
});
