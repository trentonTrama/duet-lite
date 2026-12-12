// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, ToastProvider, Tooltip, useToast } from './index.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Notify({ message }: { message: string }) {
  const toast = useToast();
  return (
    <Button
      onClick={() => {
        toast(message);
      }}
    >
      Notify
    </Button>
  );
}

describe('Toast', () => {
  it('shows a note in a live region, then takes it away', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Notify message="Marked unread" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Notify' }));
    const note = screen.getByText('Marked unread');
    expect(note.parentElement?.getAttribute('aria-live')).toBe('polite');
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByText('Marked unread')).toBeNull();
  });

  it('keeps the newest three', () => {
    let n = 0;
    function Many() {
      const toast = useToast();
      return (
        <Button
          onClick={() => {
            toast(`Note ${String(++n)}`);
          }}
        >
          More
        </Button>
      );
    }
    render(
      <ToastProvider>
        <Many />
      </ToastProvider>,
    );
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByText('Note 1')).toBeNull();
    for (const kept of ['Note 2', 'Note 3', 'Note 4']) expect(screen.getByText(kept)).toBeTruthy();
  });

  it('says what it needs when used outside a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Notify message="x" />)).toThrow(/ToastProvider/);
  });
});

describe('Tooltip', () => {
  const back = () => screen.getByRole('button', { name: 'Back' });
  const renderBack = () =>
    render(
      <Tooltip content="Back (⌘[)">
        <button type="button" aria-label="Back" title="Back">
          ‹
        </button>
      </Tooltip>,
    );

  it('describes its control, and replaces its title', () => {
    renderBack();
    const tip = document.getElementById(back().getAttribute('aria-describedby') ?? '');
    expect(tip?.textContent).toBe('Back (⌘[)');
    expect(back().hasAttribute('title')).toBe(false);
  });

  it('shows on focus, and Escape hides it', () => {
    renderBack();
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => {
      back().focus();
    });
    expect(screen.getByRole('tooltip').textContent).toBe('Back (⌘[)');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows on hover only after a moment', () => {
    vi.useFakeTimers();
    renderBack();
    fireEvent.pointerEnter(back());
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByRole('tooltip')).toBeTruthy();
    // Long enough to move onto the hint, which keeps it.
    fireEvent.pointerLeave(back());
    fireEvent.pointerEnter(screen.getByRole('tooltip'));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.pointerLeave(back());
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
