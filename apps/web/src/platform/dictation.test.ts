// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findDictation } from './index.ts';

// A stand-in for the browser's speech recognition: the test says what it hears.
class FakeSpeech {
  static last: FakeSpeech | undefined;
  continuous = false;
  interimResults = false;
  lang = '';
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => {
    this.onend?.();
  });
  constructor() {
    FakeSpeech.last = this;
  }
  hear(...results: [string, boolean][]) {
    const list = results.map(([transcript, isFinal]) =>
      Object.assign([{ transcript }], { isFinal }),
    );
    this.onresult?.({ resultIndex: 0, results: list });
  }
}

const events = () => ({ text: vi.fn(), end: vi.fn(), problem: vi.fn() });
const field = (value: string) => Object.assign(document.createElement('textarea'), { value });
const global = window as unknown as Record<string, unknown>;

afterEach(() => {
  delete global['webkitSpeechRecognition'];
  delete global['duetDesktop'];
});

describe('dictation', () => {
  it('is missing where the browser has no speech recognition, as in Firefox', () => {
    expect(findDictation()).toBeNull();
  });

  it('in a browser, writes what it hears after what’s there, and drops words after stopping', () => {
    global['webkitSpeechRecognition'] = FakeSpeech;
    const dictation = findDictation();
    expect(dictation?.kind).toBe('browser');
    const on = events();
    const stop = dictation?.start(field('Book the venue'), on);
    FakeSpeech.last?.hear(['for March', false]);
    expect(on.text).toHaveBeenLastCalledWith('Book the venue for March');
    FakeSpeech.last?.hear(['for March', true], [' and April', false]);
    expect(on.text).toHaveBeenLastCalledWith('Book the venue for March and April');
    stop?.();
    FakeSpeech.last?.hear(['late words', true]);
    expect(on.text).toHaveBeenCalledTimes(2);
    expect(on.end).toHaveBeenCalledOnce();
  });

  it('says when the microphone is blocked, and keeps quiet about silence', () => {
    global['webkitSpeechRecognition'] = FakeSpeech;
    const on = events();
    findDictation()?.start(field(''), on);
    FakeSpeech.last?.onerror?.({ error: 'no-speech' });
    expect(on.problem).not.toHaveBeenCalled();
    FakeSpeech.last?.onerror?.({ error: 'not-allowed' });
    expect(on.problem).toHaveBeenCalledWith('Microphone access is blocked for this page');
  });

  it('in the desktop app, asks for macOS Dictation, which ends when the field is left', async () => {
    const dictate = vi.fn(() => Promise.resolve(true));
    global['duetDesktop'] = { dictate };
    // The desktop's own, even though Chromium has speech recognition too.
    global['webkitSpeechRecognition'] = FakeSpeech;
    const dictation = findDictation();
    expect(dictation?.kind).toBe('desktop');
    const box = field('');
    document.body.append(box);
    const on = events();
    dictation?.start(box, on);
    await Promise.resolve();
    expect(dictate).toHaveBeenCalledOnce();
    box.dispatchEvent(new Event('blur'));
    expect(on.end).toHaveBeenCalledOnce();
    box.remove();
  });

  it('in the desktop app, ends once, and keeps quiet about an answer that comes after stopping', async () => {
    let answer: (started: boolean) => void = () => undefined;
    const dictate = () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    global['duetDesktop'] = { dictate };
    const box = field('');
    const on = events();
    const stop = findDictation()?.start(box, on);
    stop?.();
    box.dispatchEvent(new Event('blur'));
    answer(false);
    await Promise.resolve();
    expect(on.end).toHaveBeenCalledOnce();
    expect(on.problem).not.toHaveBeenCalled();
  });

  it('in the desktop app, says so when Dictation couldn’t start', async () => {
    global['duetDesktop'] = { dictate: () => Promise.resolve(false) };
    const on = events();
    findDictation()?.start(field(''), on);
    await vi.waitFor(() => {
      expect(on.end).toHaveBeenCalledOnce();
    });
    expect(on.problem).toHaveBeenCalledOnce();
  });
});
