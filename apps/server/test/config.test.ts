import { chmodSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { findExecutable } from '../src/modules/app/app.service.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

test('starts on 4320 with a gitignored data folder by default', () => {
  const config = loadConfig({}, '/work');
  expect(config.port).toBe(4320);
  expect(config.dataFolder).toBe(path.join(repoRoot, '.dev-data'));
  expect(config.defaultCwd).toBe('/work');
  expect(config.permissionMode).toBe('auto');
  expect(config.claudeBin).toBe('claude');
});

test('reads every setting from the environment', () => {
  const web = mkdtempSync(path.join(tmpdir(), 'duet-web-'));
  writeFileSync(path.join(web, 'index.html'), '<!doctype html>');
  const config = loadConfig(
    {
      PORT: '4999',
      DUET_DATA: 'here',
      DUET_USER: 'alex',
      DUET_CWD: '/projects',
      DUET_PERMISSION_MODE: 'default',
      DUET_CLAUDE_BIN: '/opt/claude',
      DUET_WEB: web,
      DUET_EXIT_WITH_STDIN: '1',
      PATH: '/bin',
    },
    '/work',
  );
  expect(config).toEqual({
    port: 4999,
    dataFolder: '/work/here',
    userName: 'alex',
    defaultCwd: '/projects',
    permissionMode: 'default',
    claudeBin: '/opt/claude',
    searchPath: '/bin',
    claudeEnv: {
      PATH: '/bin',
      MCP_CONNECTION_NONBLOCKING: 'false',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'true',
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    },
    devOrigin: null,
    webFolder: web,
    exitWithStdin: true,
  });
});

test('starts runs with a clean environment: nothing of duet-lite’s, or of what started it', () => {
  const { claudeEnv } = loadConfig({
    HOME: '/Users/alex',
    PATH: '/bin',
    DUET_DATA: '/tmp/duet',
    DUET_APP_TOKEN: 'secret',
    CLAUDECODE: '1',
    CLAUDE_CODE_ENTRYPOINT: 'desktop',
    MCP_CONNECTION_NONBLOCKING: 'true',
    ELECTRON_RUN_AS_NODE: '1',
    DISABLE_AUTOUPDATER: '1',
  });
  expect(claudeEnv).toEqual({
    HOME: '/Users/alex',
    PATH: '/bin',
    MCP_CONNECTION_NONBLOCKING: 'false',
    ENABLE_CLAUDEAI_MCP_SERVERS: 'true',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  });
});

test('serves no frontend and outlives standard input unless told to', () => {
  const config = loadConfig({}, '/work');
  expect(config.webFolder).toBeNull();
  expect(config.exitWithStdin).toBe(false);
});

test('refuses a frontend folder that was never built', () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'duet-web-'));
  expect(() => loadConfig({ DUET_WEB: empty }, '/work')).toThrow(/no index.html/);
});

test("refuses the old app's data folder, however it's named", () => {
  const link = path.join(mkdtempSync(path.join(tmpdir(), 'duet-link-')), 'data');
  symlinkSync(path.join(repoRoot, 'data'), link);
  const names = [path.join(repoRoot, 'data'), 'data', './data/', 'data/../data', 'data/sub', link];
  if (process.platform === 'darwin') names.push('Data');
  for (const name of names) {
    expect(() => loadConfig({ DUET_DATA: name }, repoRoot), name).toThrow(/old app/);
  }
  expect(() => loadConfig({ DUET_DATA: 'data-new' }, repoRoot)).not.toThrow();
  expect(() => loadConfig({ DUET_DATA: '..data' }, repoRoot)).not.toThrow();
});

test.each(['0', '65536', '43.2', 'http', '4317', '0x10ED', '1e3', ' 4320'])(
  'refuses PORT=%s',
  (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
  },
);

test('finds the claude CLI by path or on PATH', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'duet-bin-'));
  const bin = path.join(folder, 'claude');
  writeFileSync(bin, '#!/bin/sh\n');
  chmodSync(bin, 0o755);
  const notRunnable = path.join(folder, 'notes');
  writeFileSync(notRunnable, '');

  expect(findExecutable('claude', `/nowhere${path.delimiter}${folder}`)).toBe(bin);
  expect(findExecutable(bin, '')).toBe(bin);
  expect(findExecutable('claude', '/nowhere')).toBeNull();
  expect(findExecutable('notes', folder)).toBeNull();
});
