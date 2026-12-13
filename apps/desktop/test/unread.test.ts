import { afterEach, expect, test, vi } from 'vitest';
import { countUnread, unreadBadge } from '../src/unread.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const lists: Record<string, unknown> = {
  '/api/tasks': [{ isUnread: true }, { isUnread: false }, { isUnread: true }],
  '/api/meetings': [{ isUnread: true }],
};
const backend = (url: string) => {
  const list = lists[new URL(url).pathname];
  return Promise.resolve(Response.json(list, { status: list ? 200 : 404 }));
};

test('counts the TODOs and meetings with something new', async () => {
  vi.stubGlobal('fetch', vi.fn(backend));
  await expect(countUnread('http://127.0.0.1:4320')).resolves.toBe(3);
});

test('reads once for a burst of changes, and says nothing while the backend can’t answer', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(backend);
  vi.stubGlobal('fetch', fetch);
  const show = vi.fn();
  const refresh = unreadBadge('http://127.0.0.1:4320', show);
  refresh();
  refresh();
  refresh();
  await vi.runAllTimersAsync();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(show).toHaveBeenCalledExactlyOnceWith(3);
  fetch.mockRejectedValue(new Error('restarting'));
  refresh();
  await vi.runAllTimersAsync();
  expect(show).toHaveBeenCalledOnce();
});
