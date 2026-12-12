// Keeps the Tailwind theme and the design system's tokens in step, and the app free of web fonts.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  actionItemStatusLook,
  approvalStatusLook,
  projectStatusLook,
  runStatusLook,
  scheduleStateLook,
  memoryStateLook,
  syncStatusLook,
  taskStatusLook,
} from '../src/index.ts';

const src = new URL('../src/', import.meta.url);
const read = (path: string) =>
  readFileSync(new URL(path, src), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokenFiles = readdirSync(new URL('tokens/', src)).map((name) => `tokens/${name}`);
const tokens = tokenFiles.map(read).join('\n');
const theme = read('theme.css');

const declarations = (css: string) =>
  new Map(
    [...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
      m[1] ?? '',
      (m[2] ?? '').replace(/\s+/g, ' ').trim(),
    ]),
  );
const defined = declarations(tokens);

test('the theme only points at tokens that exist', () => {
  const used = [...theme.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1] ?? '');
  expect(used.filter((name) => !defined.has(name))).toEqual([]);
});

test('theme values that share a token’s name repeat its value exactly', () => {
  const shared = [...declarations(theme)].filter(([name]) => defined.has(name));
  expect(shared.length).toBeGreaterThan(0);
  for (const [name, value] of shared) expect(value, name).toBe(defined.get(name));
});

test('no stylesheet loads anything from the web', () => {
  for (const file of [...tokenFiles, 'styles.css', 'theme.css']) {
    expect(read(file), file).not.toMatch(/https?:\/\//);
  }
});

test('no status is shown in vermilion, which is kept for the one main action', () => {
  const looks = [
    taskStatusLook,
    runStatusLook,
    approvalStatusLook,
    actionItemStatusLook,
    syncStatusLook,
    projectStatusLook,
    scheduleStateLook,
    memoryStateLook,
  ];
  for (const map of looks)
    for (const { tone } of Object.values(map)) expect(tone).not.toBe('accent');
});
