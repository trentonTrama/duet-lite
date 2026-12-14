import { afterEach, expect, test, vi } from 'vitest';
import { isPromptChange, newTaskPrompts, trayPrompts } from '../src/prompts.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

// Invented, like the spec's examples.
const prompts = [
  { id: 1, icon: '📝', title: 'After a meeting', place: 'new-task', question: 'Which meeting?' },
  { id: 2, icon: '✉️', title: 'Draft a reply', place: 'task', question: null },
  { id: 4, icon: '☀️', title: 'Plan my day', place: 'new-task', question: null },
];
const answer = (list: unknown, status = 200) =>
  vi.fn(() => Promise.resolve(Response.json(list, { status })));

test('reads only the prompts that make a new TODO, and which ask first', async () => {
  const fetch = answer(prompts);
  vi.stubGlobal('fetch', fetch);
  await expect(newTaskPrompts('http://127.0.0.1:4320')).resolves.toEqual([
    { id: 1, icon: '📝', title: 'After a meeting', asks: true },
    { id: 4, icon: '☀️', title: 'Plan my day', asks: false },
  ]);
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:4320/api/prompts', expect.anything());
});

test('shows them again only when they change, and not while the backend can’t say', async () => {
  const fetch = answer(prompts);
  vi.stubGlobal('fetch', fetch);
  const show = vi.fn();
  const refresh = trayPrompts('http://127.0.0.1:4320', show);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  refresh();
  await settle();
  refresh();
  await settle();
  expect(show).toHaveBeenCalledOnce();
  fetch.mockImplementation(() => Promise.resolve(Response.json({}, { status: 503 })));
  refresh();
  await settle();
  expect(show).toHaveBeenCalledOnce();
  fetch.mockImplementation(() => Promise.resolve(Response.json(prompts.slice(2))));
  refresh();
  await settle();
  expect(show).toHaveBeenLastCalledWith([{ id: 4, icon: '☀️', title: 'Plan my day', asks: false }]);
});

test('a change to a prompt is one the menu cares about', () => {
  expect(isPromptChange('{"type":"changed","resource":"prompt","id":4}')).toBe(true);
  expect(isPromptChange('{"type":"changed","resource":"task","id":4}')).toBe(false);
  expect(isPromptChange('not json')).toBe(false);
});
