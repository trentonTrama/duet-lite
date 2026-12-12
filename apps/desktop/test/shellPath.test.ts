import { expect, test } from 'vitest';
import { loginShellPath } from '../src/shellPath.ts';

const none = () => false;

test('takes the login shell’s PATH, past anything its profile prints', () => {
  const calls: [string, string[]][] = [];
  const found = loginShellPath(
    { PATH: '/usr/bin:/bin', SHELL: '/bin/fish' },
    (shell, args) => {
      calls.push([shell, args]);
      return 'Welcome back!\n__PATH__/opt/tools/bin:/usr/bin:/bin__PATH__';
    },
    none,
  );
  expect(found).toBe('/opt/tools/bin:/usr/bin:/bin');
  expect(calls[0]?.[0]).toBe('/bin/fish');
  expect(calls[0]?.[1][0]).toBe('-ilc');
});

test('keeps the PATH it has when the shell fails', () => {
  const found = loginShellPath(
    { PATH: '/usr/bin:/bin' },
    () => {
      throw new Error('broken profile');
    },
    none,
  );
  expect(found).toBe('/usr/bin:/bin');
});

test('adds the usual install folders that exist, once', () => {
  const found = loginShellPath(
    { PATH: '/usr/bin' },
    () => '__PATH__/usr/bin:/usr/local/bin__PATH__',
    (folder) => folder === '/opt/homebrew/bin' || folder === '/usr/local/bin',
  );
  expect(found).toBe('/usr/bin:/usr/local/bin:/opt/homebrew/bin');
});
