// @vitest-environment jsdom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearWaitingCommands, useCommand } from './commands.ts';
import { useShortcuts } from './useShortcuts.ts';

// Only the TODO list's page has the filter, as in the app.
function Page() {
  useShortcuts();
  const { pathname } = useLocation();
  return (
    <>
      <p>At {pathname}</p>
      {pathname === '/' && <Filter />}
    </>
  );
}
function Filter() {
  const box = useRef<HTMLInputElement>(null);
  useCommand('filter', () => {
    box.current?.focus();
  });
  return <input ref={box} aria-label="Filter TODOs" />;
}
function ListAtHome({ list }: { list: ReactNode }) {
  return useLocation().pathname === '/' ? list : null;
}
function Offers({ name, run }: { name: string; run: () => void }) {
  useCommand('comment', run);
  return <textarea aria-label={name} />;
}

function show(path: string, extra?: ReactNode) {
  const root = createRootRoute();
  const page = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => (
      <>
        <Page />
        {extra}
      </>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}
const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });

describe('the keymap', () => {
  afterEach(() => {
    cleanup();
    clearWaitingCommands();
  });

  it('goes to Projects on P, Calendar on M and Memory on R, as today', async () => {
    const router = show('/');
    await screen.findByText('At /');
    for (const [key, to] of [
      ['p', '/p'],
      ['m', '/c'],
      ['r', '/mem'],
    ] as const) {
      press(key);
      await screen.findByText(`At ${to}`);
    }
    // ⇧P and ⌘P are someone else's.
    press('P', { shiftKey: true });
    press('p', { metaKey: true });
    expect(router.state.location.pathname).toBe('/mem');
  });

  it('makes N a new schedule on Scheduled', async () => {
    show('/s/4');
    await screen.findByText('At /s/4');
    press('n');
    await screen.findByText('At /s/new');
  });

  it('starts a TODO by voice on V, but not on Scheduled', async () => {
    const byVoice = vi.fn();
    function Voice() {
      useCommand('voice-task', byVoice);
      return null;
    }
    const router = show('/s', <Voice />);
    await screen.findByText('At /s');
    press('v');
    expect(byVoice).not.toHaveBeenCalled();
    await act(() => router.navigate({ to: '/c' }));
    press('v');
    expect(byVoice).toHaveBeenCalledOnce();
  });

  it('takes / to the TODO list’s filter from any page', async () => {
    show('/c');
    await screen.findByText('At /c');
    press('/');
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Filter TODOs' }));
    });
  });

  it('leaves letters to a field being typed in', async () => {
    const router = show('/');
    const box = await screen.findByRole('textbox', { name: 'Filter TODOs' });
    act(() => {
      box.focus();
    });
    press('p');
    expect(router.state.location.pathname).toBe('/');
  });

  it('takes J to the TODO list from a page without it, and moves once there', async () => {
    const moved = vi.fn();
    function List() {
      useCommand('next-task', moved);
      return null;
    }
    const router = show('/c', <ListAtHome list={<List />} />);
    await screen.findByText('At /c');
    press('j');
    await waitFor(() => {
      expect(moved).toHaveBeenCalledOnce();
    });
    expect(router.state.location.pathname).toBe('/');
  });

  it('gives C to whatever offered it last', async () => {
    const first = vi.fn();
    const second = vi.fn();
    show(
      '/t/1',
      <>
        <Offers name="Reply" run={first} />
        <Offers name="Other" run={second} />
      </>,
    );
    await screen.findByText('At /t/1');
    press('c');
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });
});
