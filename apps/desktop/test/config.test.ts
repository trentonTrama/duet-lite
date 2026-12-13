import path from 'node:path';
import { expect, test } from 'vitest';
import { backendEnv, loadDesktopConfig } from '../src/config.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

test('runs the backend on 4320 with its data in the desktop’s own folder', () => {
  const config = loadDesktopConfig(
    {},
    '/Users/someone/Library/Application Support/duet-lite-desktop',
    false,
  );
  expect(config.port).toBe(4320);
  expect(config.webUrl).toBeNull();
  expect(config.dataFolder).toBe(
    '/Users/someone/Library/Application Support/duet-lite-desktop/data',
  );
  expect(config.backend).toEqual({
    command: 'node',
    args: [path.join(repoRoot, 'apps/server/src/main.ts')],
    cwd: repoRoot,
    env: {},
  });
});

test('packaged, runs the backend with the app’s own Node and serves the built page', () => {
  const config = loadDesktopConfig({}, '/u', true, '/Applications/duet-lite.app/Contents/MacOS/x');
  expect(config.backend).toEqual({
    command: '/Applications/duet-lite.app/Contents/MacOS/x',
    args: [path.join(repoRoot, 'apps/server/src/main.ts')],
    cwd: repoRoot,
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      DUET_WEB: path.join(repoRoot, 'apps/web/dist'),
    },
  });
  expect(backendEnv(config, { NODE_ENV: 'development' }, '/bin')).toMatchObject({
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
  });
});

test('takes the data folder, port and development page from the environment', () => {
  const config = loadDesktopConfig(
    { DUET_DATA: '/tmp/x', PORT: '4399', DUET_WEB_URL: 'http://127.0.0.1:5173' },
    '/u',
    false,
  );
  expect(config).toMatchObject({
    dataFolder: '/tmp/x',
    port: 4399,
    webUrl: 'http://127.0.0.1:5173/',
  });
});

test('the window only ever points at this computer, and never at Vite once packaged', () => {
  for (const url of [
    'https://example.com',
    'http://192.168.1.2:5173',
    'http://127.0.0.1:5173/evil',
    'file:///x',
  ]) {
    expect(() => loadDesktopConfig({ DUET_WEB_URL: url }, '/u', false)).toThrow(/DUET_WEB_URL/);
  }
  expect(
    loadDesktopConfig({ DUET_WEB_URL: 'http://127.0.0.1:5173' }, '/u', true).webUrl,
  ).toBeNull();
});

test('a packaged app ignores PORT from the shell, and takes its own DUET_PORT', () => {
  expect(loadDesktopConfig({ PORT: '3000' }, '/u', true).port).toBe(4320);
  expect(loadDesktopConfig({ PORT: '3000', DUET_PORT: '4399' }, '/u', true).port).toBe(4399);
  expect(() => loadDesktopConfig({ DUET_PORT: 'x' }, '/u', true)).toThrow(/DUET_PORT/);
});

test('refuses a port that isn’t one', () => {
  expect(() => loadDesktopConfig({ PORT: 'http' }, '/u', false)).toThrow(/PORT/);
  expect(() => loadDesktopConfig({ PORT: '70000' }, '/u', false)).toThrow(/PORT/);
});

test('the backend gets the shell’s PATH, its port and data, and Vite’s origin in development', () => {
  const env = backendEnv(
    loadDesktopConfig({ DUET_DATA: '/tmp/x', DUET_WEB_URL: 'http://127.0.0.1:5173' }, '/u', false),
    { PATH: '/usr/bin', HOME: '/Users/someone' },
    '/opt/homebrew/bin:/usr/bin',
  );
  expect(env).toEqual({
    PATH: '/opt/homebrew/bin:/usr/bin',
    HOME: '/Users/someone',
    PORT: '4320',
    DUET_DATA: '/tmp/x',
    DUET_EXIT_WITH_STDIN: '1',
    DUET_DEV_ORIGIN: 'http://127.0.0.1:5173',
  });
  expect(backendEnv(loadDesktopConfig({}, '/u', false), {}, '/bin')).not.toHaveProperty(
    'DUET_DEV_ORIGIN',
  );
});
