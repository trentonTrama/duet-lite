// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const global = window as unknown as Record<string, unknown>;
let heard: ((text: string) => void) | undefined;
const stopped = vi.fn();
// The browser's speech recognition, reduced to what the button needs.
class FakeSpeech {
  onresult: ((event: unknown) => void) | null = null;
  onerror = null;
  onend: (() => void) | null = null;
  start() {
    heard = (transcript) => {
      this.onresult?.({
        resultIndex: 0,
        results: [Object.assign([{ transcript }], { isFinal: true })],
      });
    };
  }
  stop() {
    stopped();
    this.onend?.();
  }
}

// The UI module finds dictation once, so each test loads it afresh.
async function show() {
  const ui = await import('./index.ts');
  function Box() {
    const [text, setText] = useState('');
    const box = useRef<HTMLTextAreaElement>(null);
    return (
      <ui.ToastProvider>
        <textarea
          ref={box}
          aria-label="Reply"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
        <ui.Dictate target={box} onChange={setText} />
        <button
          type="button"
          onClick={() => {
            ui.stopDictation();
            setText('');
          }}
        >
          Send
        </button>
      </ui.ToastProvider>
    );
  }
  render(<Box />);
}

beforeEach(() => {
  vi.resetModules();
  heard = undefined;
  stopped.mockClear();
});
afterEach(() => {
  cleanup();
  delete global['webkitSpeechRecognition'];
});

describe('Dictate', () => {
  it('isn’t there without speech recognition, as in Firefox', async () => {
    await show();
    expect(screen.queryByRole('button', { name: /Dictate/ })).toBeNull();
  });

  it('writes what it hears into the box, and stops on a second click', async () => {
    global['webkitSpeechRecognition'] = FakeSpeech;
    await show();
    const mic = screen.getByRole('button', { name: 'Dictate' });
    fireEvent.click(mic);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Reply' }));
    expect(mic.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      heard?.('Book the venue');
    });
    expect(screen.getByRole('textbox', { name: 'Reply' })).toHaveProperty(
      'value',
      'Book the venue',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop dictating' }));
    expect(stopped).toHaveBeenCalledOnce();
    expect(mic.getAttribute('aria-pressed')).toBe('false');
  });

  it('stops when the message is sent', async () => {
    global['webkitSpeechRecognition'] = FakeSpeech;
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(stopped).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Dictate' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });
});
