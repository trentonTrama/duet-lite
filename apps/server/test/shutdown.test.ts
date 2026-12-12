import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { expect, test, vi } from 'vitest';
import { stopper, stopWhenAsked } from '../src/shutdown.ts';

function setUp({ close = async () => {}, graceMs = 1000 } = {}) {
  const order: string[] = [];
  const exit = vi.fn((code: number) => void order.push(`exit ${code}`));
  const said: string[] = [];
  const stop = stopper({
    app: {
      close: async () => {
        await close();
        order.push('server');
      },
    },
    db: {
      $disconnect: () => {
        order.push('database');
        return Promise.resolve();
      },
    },
    exit,
    say: (message) => said.push(message),
    graceMs,
  });
  return { stop, exit, order, said };
}

test('closes the server, then the database, then exits cleanly', async () => {
  const { stop, order, said } = setUp();
  await stop('Got SIGTERM');
  expect(order).toEqual(['server', 'database', 'exit 0']);
  expect(said).toEqual(['Got SIGTERM: stopping.']);
});

test('a second stop while the first waits ends it at once', async () => {
  let finish = () => {};
  const { stop, exit } = setUp({ close: () => new Promise<void>((done) => (finish = done)) });
  const first = stop('Got SIGINT');
  await stop('Got SIGINT');
  expect(exit).toHaveBeenCalledWith(1);
  finish();
  await first;
});

test('exits as a failure when closing fails', async () => {
  const { stop, exit, said } = setUp({
    close: () => Promise.reject(new Error('stuck')),
  });
  await stop('Got SIGTERM');
  expect(exit).toHaveBeenCalledWith(1);
  expect(said.at(-1)).toMatch(/stuck/);
});

test("doesn't wait for ever on a request that never finishes", async () => {
  vi.useFakeTimers();
  try {
    const { stop, exit } = setUp({ close: () => new Promise(() => {}), graceMs: 50 });
    void stop('Got SIGTERM');
    await vi.advanceTimersByTimeAsync(60);
    expect(exit).toHaveBeenCalledWith(1);
  } finally {
    vi.useRealTimers();
  }
});

function fakeProcess() {
  const proc = new EventEmitter() as EventEmitter & { stdin: PassThrough };
  proc.stdin = new PassThrough();
  return proc;
}

test('stops on the signals a terminal or the desktop app sends', () => {
  const proc = fakeProcess();
  const stop = vi.fn(async () => {});
  stopWhenAsked(stop, { exitWithStdin: false }, proc as unknown as NodeJS.Process);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) proc.emit(signal);
  expect(stop.mock.calls).toEqual([['Got SIGINT'], ['Got SIGTERM'], ['Got SIGHUP']]);
});

test('stops when standard input closes, only if asked to', async () => {
  for (const exitWithStdin of [true, false]) {
    const proc = fakeProcess();
    const stop = vi.fn(async () => {});
    stopWhenAsked(stop, { exitWithStdin }, proc as unknown as NodeJS.Process);
    proc.stdin.end();
    await new Promise((done) => setImmediate(done));
    expect(stop.mock.calls.length, String(exitWithStdin)).toBe(exitWithStdin ? 1 : 0);
  }
});
