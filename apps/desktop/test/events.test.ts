import { afterEach, expect, test, vi } from 'vitest';
import { followEvents, parseMessages, type StreamMessage } from '../src/events.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('reads whole messages, keeps a half one for later, and skips keep-alives', () => {
  const seen: StreamMessage[] = [];
  const rest = parseMessages(
    ': keep-alive\n\nevent: changed\ndata: {"id":1}\n\nevent: run\r\ndata: {"run"',
    (message) => seen.push(message),
  );
  expect(seen).toEqual([{ type: 'changed', data: '{"id":1}' }]);
  expect(rest).toBe('event: run\ndata: {"run"');
  parseMessages(`${rest}:2}\n\n`, (message) => seen.push(message));
  expect(seen[1]).toEqual({ type: 'run', data: '{"run":2}' });
});

// A stream that sends `chunks`, then ends.
const stream = (...chunks: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }),
  );

test('follows the stream, and tries again when it drops', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(stream('event: changed\ndata: {}\n\n'))
    .mockRejectedValueOnce(new Error('restarting'))
    .mockResolvedValue(stream());
  vi.stubGlobal('fetch', fetch);
  const message = vi.fn();
  const open = vi.fn();
  const stop = followEvents('http://127.0.0.1:4320', { message, open, retryMs: 1 });
  await vi.waitFor(() => {
    expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
  stop();
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:4320/api/events', expect.anything());
  expect(message).toHaveBeenCalledWith({ type: 'changed', data: '{}' });
  expect(open).toHaveBeenCalled();
  // Stopped, it stays stopped.
  const calls = fetch.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(fetch.mock.calls.length).toBe(calls);
});

test('a stream gone silent is given up on, and opened again', async () => {
  // One that never sends anything, until it's aborted.
  const silent = (_url: string, init: { signal: AbortSignal }) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        reject(new Error('aborted'));
      });
    });
  const fetch = vi.fn(silent);
  vi.stubGlobal('fetch', fetch);
  const stop = followEvents('http://127.0.0.1:4320', { message: vi.fn(), retryMs: 1, idleMs: 5 });
  await vi.waitFor(() => {
    expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
  stop();
});
