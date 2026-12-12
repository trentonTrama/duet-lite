import { expect, test } from 'vitest';
import { loginShellPath } from '../src/shellPath.ts';

const none = () => false;

test('takes the login shell’s PATH, past anything its profile prints', async () => {
  const calls: [string, string[]][] = [];
  const found = await loginShellPath(
    { PATH: '/usr/bin:/bin', SHELL: '/bin/fish' },
    (shell, args) => {
      calls.push([shell, args]);
      return Promise.resolve('Welcome back!\n__PATH__/opt/tools/bin:/usr/bin:/bin__PATH__');
    },
    none,
  );
  expect(found).toBe('/opt/tools/bin:/usr/bin:/bin');
  expect(calls[0]?.[0]).toBe('/bin/fish');
  expect(calls[0]?.[1][0]).toBe('-ilc');
});

test('keeps the PATH it has when the shell fails', async () => {
  const found = await loginShellPath(
    { PATH: '/usr/bin:/bin' },
    () => Promise.reject(new Error('broken profile')),
    none,
  );
  expect(found).toBe('/usr/bin:/bin');
});

test('adds the usual install folders that exist, once', async () => {
  const found = await loginShellPath(
    { PATH: '/usr/bin' },
    () => Promise.resolve('__PATH__/usr/bin:/usr/local/bin__PATH__'),
    (folder) => folder === '/opt/homebrew/bin' || folder === '/usr/local/bin',
  );
  expect(found).toBe('/usr/bin:/usr/local/bin:/opt/homebrew/bin');
});
