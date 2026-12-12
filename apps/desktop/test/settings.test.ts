import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { loadSettings, saveSettings } from '../src/settings.ts';

const file = () =>
  path.join(mkdtempSync(path.join(tmpdir(), 'duet-desktop-')), 'sub', 'settings.json');

test('notifies about every reply until told otherwise', () => {
  expect(loadSettings(file())).toEqual({ notify: 'all' });
});

test('keeps what was chosen', () => {
  const where = file();
  saveSettings(where, { notify: 'scheduled' });
  expect(loadSettings(where)).toEqual({ notify: 'scheduled' });
});

test('falls back to the default for a broken or unknown setting', () => {
  const where = file();
  saveSettings(where, { notify: 'off' });
  writeFileSync(where, '{"notify": "sometimes"}');
  expect(loadSettings(where)).toEqual({ notify: 'all' });
  writeFileSync(where, 'not json');
  expect(loadSettings(where)).toEqual({ notify: 'all' });
  writeFileSync(where, 'null');
  expect(loadSettings(where)).toEqual({ notify: 'all' });
});
