import type { Agent } from '@duet-lite/contract/types';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

// An `@` that starts a word, and the handle typed after it so far, just before the caret.
const typing = /(?:^|\s)@([a-z0-9-]*)$/i;

/**
 * Offers the conversation's agents while an `@handle` is being typed: the arrows move through
 * them, Enter or Tab puts the chosen one in, and Escape puts the list away.
 */
export function useMentions(agents: Agent[], draft: string, setDraft: (text: string) => void) {
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  // Where the user put the list away, so it stays away for that `@` only.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  // Where to put the caret once a chosen mention is in the box.
  const placeCaret = useRef<{ textarea: HTMLTextAreaElement; at: number } | null>(null);
  // Before the browser paints or takes the next key, so what's typed next goes after it.
  useLayoutEffect(() => {
    const place = placeCaret.current;
    if (!place) return;
    placeCaret.current = null;
    place.textarea.setSelectionRange(place.at, place.at);
  });

  // The draft can change without the caret moving, as when a send takes out what was sent.
  const at = Math.min(caret, draft.length);
  const match = typing.exec(draft.slice(0, at));
  const query = match?.[1]?.toLowerCase() ?? '';
  const start = match ? at - query.length - 1 : -1;
  const options = match ? agents.filter(({ handle }) => handle.startsWith(query)) : [];
  // Put away for that `@` only: once it's gone, a new one offers the list again.
  if (dismissedAt !== null && dismissedAt !== start) setDismissedAt(null);
  const open = options.length > 0 && dismissedAt !== start;
  const current = Math.min(active, options.length - 1);

  const choose = (agent: Agent, textarea: HTMLTextAreaElement) => {
    const inserted = `@${agent.handle} `;
    setDraft(draft.slice(0, start) + inserted + draft.slice(at));
    const after = start + inserted.length;
    setCaret(after);
    setActive(0);
    placeCaret.current = { textarea, at: after };
  };

  /** Handles a key the list wants. Returns whether it did, so the box leaves it alone. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return false;
    const option = options[current];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + options.length) % options.length);
    } else if ((event.key === 'Enter' || event.key === 'Tab') && option) {
      choose(option, event.currentTarget);
    } else if (event.key === 'Escape') {
      setDismissedAt(start);
    } else return false;
    event.preventDefault();
    return true;
  };

  return {
    open,
    options,
    active: current,
    choose,
    onKeyDown,
    /** Call as the caret moves: on input, click and key up. */
    track: (textarea: HTMLTextAreaElement) => {
      if (textarea.selectionStart !== caret) {
        setCaret(textarea.selectionStart);
        setActive(0);
      }
    },
  };
}
