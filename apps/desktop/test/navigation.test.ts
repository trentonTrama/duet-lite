import { expect, test } from 'vitest';
import { firstPage, isAppPage, laterPage, opensOutside, showsPlace } from '../src/navigation.ts';

const origin = 'http://127.0.0.1:4320';

test('only the app’s own origin is the app', () => {
  expect(isAppPage('http://127.0.0.1:4320/#/t/1', origin)).toBe(true);
  expect(isAppPage('http://127.0.0.1:4320/api/health', origin)).toBe(true);
  expect(isAppPage('http://localhost:4320/', origin)).toBe(false);
  expect(isAppPage('http://127.0.0.1:4321/', origin)).toBe(false);
  expect(isAppPage('https://127.0.0.1:4320/', origin)).toBe(false);
  expect(isAppPage('http://127.0.0.1:4320@example.com/', origin)).toBe(false);
  expect(isAppPage('not a url', origin)).toBe(false);
});

test('only web and mail links leave for another app', () => {
  expect(opensOutside('https://example.com')).toBe(true);
  expect(opensOutside('http://example.com')).toBe(true);
  expect(opensOutside('mailto:someone@example.com')).toBe(true);
  for (const url of [
    'file:///etc/hosts',
    'javascript:alert(1)',
    'smb://share',
    'x-app://x',
    'nope',
  ]) {
    expect(opensOutside(url)).toBe(false);
  }
});

test('the first page carries the token for the app to take; later ones only change the hash', () => {
  expect(firstPage('http://127.0.0.1:5173/', 'abc', '#/s')).toBe(
    'http://127.0.0.1:5173/?token=abc#/s',
  );
  expect(firstPage('http://127.0.0.1:4320/', 'abc')).toBe('http://127.0.0.1:4320/?token=abc');
  expect(laterPage('http://127.0.0.1:4320/', '#/prompts')).toBe('http://127.0.0.1:4320/#/prompts');
});

test('a TODO’s page and the pages under it show that TODO, and no other', () => {
  const page = 'http://127.0.0.1:4320/';
  expect(showsPlace(`${page}#/t/12`, '#/t/12')).toBe(true);
  expect(showsPlace(`${page}#/t/12/c/5`, '#/t/12')).toBe(true);
  expect(showsPlace(`${page}#/t/120`, '#/t/12')).toBe(false);
  expect(showsPlace(page, '#/t/12')).toBe(false);
  expect(showsPlace('', '#/t/12')).toBe(false);
});
