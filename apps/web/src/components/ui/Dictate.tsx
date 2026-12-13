import { Mic } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { cn } from '../../lib/cn.ts';
import { findDictation } from '../../platform/index.ts';
import { Button } from './Button.tsx';
import { IconButton } from './IconButton.tsx';
import { useToast } from './Toast.tsx';

// Found once, on first use: the desktop bridge and the browser's speech recognition don't come
// and go. Not on import, which tests outside a browser do.
let found: ReturnType<typeof findDictation> | undefined;
const getDictation = () => (found ??= findDictation());
// One field listens at a time, as today: starting another stops this one.
let listening: (() => void) | null = null;

/** Whether there's anything to dictate with here: not in Firefox, for one. */
export const canDictate = () => getDictation() !== null;

/** Stops whatever field is listening, such as when its message is sent. */
export function stopDictation() {
  listening?.();
}

export interface DictateProps {
  /** The box it types into. */
  target: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  /** Gets the box's whole text as the browser hears it. macOS types into the box itself. */
  onChange: (value: string) => void;
  /** Says "Dictate" beside the mic, as today's larger boxes do. */
  labelled?: boolean;
  /** Starts listening as soon as it's shown, as V does in the New TODO form. */
  autoStart?: boolean;
}

/**
 * Today's mic button: click to dictate into the box, click again (or post, which calls
 * `stopDictation`) to stop. Hidden where there's nothing to dictate with, such as Firefox.
 */
export function Dictate({ target, onChange, labelled = false, autoStart }: DictateProps) {
  const toast = useToast();
  const [on, setOn] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  // Words keep coming after a render; they go to the box's setter as it is now.
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });

  const dictation = getDictation();
  const start = () => {
    const field = target.current;
    if (!dictation || !field) return;
    listening?.();
    field.focus();
    // Words go at the end. Fields such as email have no caret to move, and would throw.
    if (field.selectionStart !== null)
      field.setSelectionRange(field.value.length, field.value.length);
    // Set before starting: a start that fails at once ends straight away, and clears them.
    const session: { end?: () => void } = {};
    const halt = () => {
      session.end?.();
    };
    stop.current = halt;
    listening = halt;
    setOn(true);
    session.end = dictation.start(field, {
      text: (text) => {
        latest.current(text);
      },
      end: () => {
        if (listening === halt) listening = null;
        // A session that ended after another began leaves the newer one shown as listening.
        if (stop.current !== halt) return;
        stop.current = null;
        setOn(false);
      },
      problem: toast,
    });
  };

  useEffect(() => {
    // After the commit: a dialog it's in opens in its own effect, which runs after this one, and
    // its box can't take focus until then.
    const soon = autoStart ? setTimeout(start, 0) : undefined;
    return () => {
      clearTimeout(soon);
      stop.current?.();
    };
    // Once, when it's shown.
  }, []);

  if (!dictation) return null;
  const label = on ? 'Stop dictating' : dictation.label;
  const toggle = () => {
    if (stop.current) stop.current();
    else start();
  };
  // Keeps focus in the box, so a second click stops dictation rather than ending it by blur.
  const keepFocus = (event: { preventDefault(): void }) => {
    event.preventDefault();
  };
  const pressed = on && 'bg-sunk text-strong inset-shadow-press';
  return labelled ? (
    <Button
      size="sm"
      variant="ghost"
      aria-pressed={on}
      title={label}
      onMouseDown={keepFocus}
      onClick={toggle}
      className={cn('self-start', pressed)}
    >
      <Mic />
      {on ? 'Listening…' : 'Dictate'}
    </Button>
  ) : (
    <IconButton
      label={label}
      size="sm"
      aria-pressed={on}
      onMouseDown={keepFocus}
      onClick={toggle}
      className={cn(pressed || undefined)}
    >
      <Mic />
    </IconButton>
  );
}
