import { beforeEach, expect, test, vi } from 'vitest';

type Handler = (event: unknown) => unknown;
const handlers = new Map<string, Handler>();
const sendActionToFirstResponder = vi.fn();
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: Handler) => {
      handlers.set(channel, handler);
    },
  },
  Menu: { sendActionToFirstResponder },
}));
const { serveBridge } = await import('../src/bridge.ts');

const origin = 'http://127.0.0.1:4320';
// A request from a frame at `url`; the window's top frame unless `top` is false.
function from(url: string, top = true) {
  const mainFrame = { url: `${origin}/` };
  const senderFrame = top && url === mainFrame.url ? mainFrame : { url };
  return { sender: { mainFrame }, senderFrame };
}
const dictate = (event: unknown) => handlers.get('duet:dictate')?.(event);

beforeEach(() => {
  handlers.clear();
  sendActionToFirstResponder.mockClear();
});

test('the app’s page starts macOS Dictation', () => {
  serveBridge(origin, 'darwin');
  expect(dictate(from(`${origin}/`))).toBe(true);
  expect(sendActionToFirstResponder).toHaveBeenCalledWith('startDictation:');
});

test('a frame, or a page from elsewhere, can’t', () => {
  serveBridge(origin, 'darwin');
  expect(dictate(from(`${origin}/`, false))).toBe(false);
  expect(dictate(from('https://example.com/'))).toBe(false);
  expect(dictate({ sender: { mainFrame: {} }, senderFrame: null })).toBe(false);
  expect(sendActionToFirstResponder).not.toHaveBeenCalled();
});

test('off macOS there is no Dictation to start', () => {
  serveBridge(origin, 'linux');
  expect(dictate(from(`${origin}/`))).toBe(false);
});
