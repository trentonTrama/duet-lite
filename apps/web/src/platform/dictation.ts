import { desktop, type DesktopBridge } from './desktop.ts';

type Field = HTMLInputElement | HTMLTextAreaElement;

interface DictationEvents {
  /** The field's whole text so far, to put in it. Only the browser's sends this. */
  text(value: string): void;
  /** Listening stopped, however it did. */
  end(): void;
  /** Something to tell the user, such as a blocked microphone. */
  problem(message: string): void;
}

export interface Dictation {
  /** On the desktop, macOS types into the field itself; in a browser the app does. */
  kind: 'desktop' | 'browser';
  /** Says on the button what dictates. */
  label: string;
  /** Starts listening into `field`, which has focus. Returns how to stop. */
  start(field: Field, on: DictationEvents): () => void;
}

// The Web Speech API, which TypeScript's DOM types leave out.
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionClass = new () => Recognition;

/** macOS Dictation: on-device, and the app needs no microphone permission, as today. */
function desktopDictation(bridge: DesktopBridge): Dictation {
  return {
    kind: 'desktop',
    label: 'Dictate (macOS Dictation)',
    start(field, on) {
      // Ends once, however it ends: by the field being left, by the app, or by macOS saying no.
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        field.removeEventListener('blur', end);
        on.end();
      };
      // Dictation ends when you press Done or Esc on its popup, or leave the field.
      field.addEventListener('blur', end, { once: true });
      bridge.dictate().then((started) => {
        // An answer after stopping is about a session that's gone: nothing to say.
        if (started || ended) return;
        on.problem('Dictation isn’t available. Turn it on in System Settings → Keyboard.');
        end();
      }, end);
      // macOS can't be told to stop; the app just stops listening for it.
      return end;
    },
  };
}

/** The browser's speech recognition (Chrome, Edge, Safari), which asks for the microphone. */
function browserDictation(Speech: RecognitionClass): Dictation {
  return {
    kind: 'browser',
    label: 'Dictate',
    start(field, on) {
      const rec = new Speech();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';
      // What's dictated goes after what's there, with a space between.
      const base = field.value && !/\s$/.test(field.value) ? `${field.value} ` : field.value;
      let done = '';
      let stopped = false;
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        on.end();
      };
      rec.onresult = (event) => {
        // Words that arrive after stopping, such as once the message is sent, are dropped.
        if (stopped) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const words = result?.[0]?.transcript ?? '';
          if (result?.isFinal) done += words;
          else interim += words;
        }
        on.text(base + done + interim);
      };
      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed')
          on.problem('Microphone access is blocked for this page');
        else if (event.error !== 'no-speech' && event.error !== 'aborted')
          on.problem(`Dictation stopped: ${event.error}`);
      };
      rec.onend = end;
      try {
        rec.start();
      } catch (error) {
        on.problem(`Dictation failed: ${error instanceof Error ? error.message : String(error)}`);
        end();
      }
      return () => {
        stopped = true;
        try {
          rec.stop();
        } catch {
          // Already stopped.
        }
        end();
      };
    },
  };
}

/**
 * How this app dictates: macOS Dictation in the desktop app, the browser's speech recognition
 * elsewhere, or nothing (Firefox has none), and then no mic button shows.
 */
export function findDictation(): Dictation | null {
  const bridge = desktop();
  if (bridge) return desktopDictation(bridge);
  const speech = window as {
    SpeechRecognition?: RecognitionClass;
    webkitSpeechRecognition?: RecognitionClass;
  };
  const Speech = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  return Speech ? browserDictation(Speech) : null;
}
