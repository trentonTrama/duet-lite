import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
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
  const config = loadConfig(
    {
      PORT: '4999',
      DUET_DATA: 'here',
      DUET_USER: 'alex',
      DUET_CWD: '/projects',
      DUET_PERMISSION_MODE: 'default',
      DUET_CLAUDE_BIN: '/opt/claude',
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
  });
});

test("refuses the old app's data folder", () => {
  expect(() => loadConfig({ DUET_DATA: path.join(repoRoot, 'data') })).toThrow(/old app/);
  expect(() => loadConfig({ DUET_DATA: 'data' }, repoRoot)).toThrow(/old app/);
});

test.each(['0', '65536', '43.2', 'http', '4317'])('refuses PORT=%s', (port) => {
  expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
});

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
