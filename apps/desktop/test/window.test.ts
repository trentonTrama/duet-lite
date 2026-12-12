import { beforeEach, expect, test, vi } from 'vitest';

const openExternal = vi.fn(() => Promise.resolve());
vi.mock('electron', () => ({ app: {}, BrowserWindow: vi.fn(), shell: { openExternal } }));
const { lockDown } = await import('../src/window.ts');

type Handler = (...args: unknown[]) => unknown;

// Just enough of Electron's WebContents to see what lockDown sets up.
function fakeContents() {
  const handlers: Record<string, Handler> = {};
  const contents = {
    on: (event: string, handler: Handler) => {
      handlers[event] = handler;
    },
    setWindowOpenHandler: (handler: Handler) => {
      handlers.windowOpen = handler;
    },
    session: {
      setPermissionRequestHandler: (handler: Handler) => {
        handlers.permissionRequest = handler;
      },
      setPermissionCheckHandler: (handler: Handler) => {
        handlers.permissionCheck = handler;
      },
    },
  };
  lockDown(contents as never, 'http://127.0.0.1:4320');
  const call = (name: string, ...args: unknown[]) => handlers[name]?.(...args);
  return { call };
}

const navigate = (
  call: (name: string, ...args: unknown[]) => unknown,
  event: string,
  url: string,
) => {
  const preventDefault = vi.fn();
  call(event, { preventDefault }, url);
  return preventDefault.mock.calls.length > 0;
};

beforeEach(() => {
  openExternal.mockClear();
});

test('the window moves between the app’s own pages', () => {
  const { call } = fakeContents();
  expect(navigate(call, 'will-navigate', 'http://127.0.0.1:4320/#/s')).toBe(false);
  expect(navigate(call, 'will-redirect', 'http://127.0.0.1:4320/')).toBe(false);
  expect(openExternal).not.toHaveBeenCalled();
});

test('a link out opens in the browser, never in the window', () => {
  const { call } = fakeContents();
  expect(navigate(call, 'will-navigate', 'https://example.com/docs')).toBe(true);
  expect(openExternal).toHaveBeenCalledWith('https://example.com/docs');
});

test('other origins leave the window; only web links open in the browser', () => {
  const { call } = fakeContents();
  for (const url of [
    'http://127.0.0.1:4010/',
    'http://localhost:4320/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'x-other-app://open',
  ]) {
    expect(navigate(call, 'will-navigate', url)).toBe(true);
  }
  expect(openExternal.mock.calls.map(([url]: unknown[]) => url)).toEqual([
    'http://127.0.0.1:4010/',
    'http://localhost:4320/',
  ]);
});

test('a redirect away from the app is stopped', () => {
  const { call } = fakeContents();
  expect(navigate(call, 'will-redirect', 'https://example.com/')).toBe(true);
});

test('new windows are never opened; web links go to the browser', () => {
  const { call } = fakeContents();
  expect(call('windowOpen', { url: 'https://example.com/' })).toEqual({ action: 'deny' });
  expect(call('windowOpen', { url: 'http://127.0.0.1:4320/#/t/1' })).toEqual({ action: 'deny' });
  expect(call('windowOpen', { url: 'file:///tmp/x' })).toEqual({ action: 'deny' });
  expect(openExternal.mock.calls.map(([url]: unknown[]) => url)).toEqual([
    'https://example.com/',
    'http://127.0.0.1:4320/#/t/1',
  ]);
});

test('webviews are refused', () => {
  const { call } = fakeContents();
  expect(navigate(call, 'will-attach-webview', '')).toBe(true);
});

test('the page may only copy to the clipboard, and only from the app', () => {
  const { call } = fakeContents();
  const ask = (permission: string, requestingUrl: string) => {
    const callback = vi.fn();
    call('permissionRequest', {}, permission, callback, { requestingUrl });
    return callback.mock.calls[0]?.[0] as unknown;
  };
  expect(ask('clipboard-sanitized-write', 'http://127.0.0.1:4320/')).toBe(true);
  expect(ask('clipboard-sanitized-write', 'https://example.com/')).toBe(false);
  for (const permission of ['media', 'geolocation', 'notifications', 'openExternal']) {
    expect(ask(permission, 'http://127.0.0.1:4320/')).toBe(false);
  }
  expect(call('permissionCheck', {}, 'clipboard-sanitized-write', 'http://127.0.0.1:4320')).toBe(
    true,
  );
  expect(call('permissionCheck', {}, 'media', 'http://127.0.0.1:4320')).toBe(false);
});
