import type { Agent } from '@duet-lite/contract/types';
import { useState, type KeyboardEvent } from 'react';

// An `@` that starts a word, and the handle typed after it so far, just before the caret.
const typing = /(?:^|\s)@([a-z0-9-]*)$/;

/**
 * Offers the conversation's agents while an `@handle` is being typed: the arrows move through
 * them, Enter or Tab puts the chosen one in, and Escape puts the list away.
 */
export function useMentions(agents: Agent[], draft: string, setDraft: (text: string) => void) {
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  // Where the user put the list away, so it stays away for that `@` only.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  const match = typing.exec(draft.slice(0, caret));
  const query = match?.[1] ?? '';
  const start = match ? caret - query.length - 1 : -1;
  const options = match ? agents.filter(({ handle }) => handle.startsWith(query)) : [];
  const open = options.length > 0 && dismissedAt !== start;
  const current = Math.min(active, options.length - 1);

  const choose = (agent: Agent, textarea: HTMLTextAreaElement) => {
    const inserted = `@${agent.handle} `;
    setDraft(draft.slice(0, start) + inserted + draft.slice(caret));
    const at = start + inserted.length;
    setCaret(at);
    setActive(0);
    // After React has put the new text in.
    requestAnimationFrame(() => {
      textarea.setSelectionRange(at, at);
    });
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
