import { useEffect, useRef } from 'react';

/**
 * What a shortcut can ask a page to do. The keys live in one place (the app's keymap), but what
 * they act on (a form, a list, a box to write in) belongs to a feature, which offers it here.
 */
export type Command =
  | 'jump'
  | 'new-task'
  | 'voice-task'
  | 'prompts'
  | 'questions'
  | 'next-task'
  | 'previous-task'
  | 'filter'
  | 'comment';

const offered = new Map<Command, (() => void)[]>();
// Asked for before anything on screen offered it, such as `/` from a page without the TODO list.
const waiting = new Set<Command>();

/**
 * Offers `command` while the component is on screen. The one mounted last wins, so a dialog's
 * box takes C from the page under it, and the page gets it back when the dialog goes.
 */
export function useCommand(command: Command, run: () => void, enabled = true) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (!enabled) return;
    const handler = () => {
      latest.current();
    };
    offered.set(command, [...(offered.get(command) ?? []), handler]);
    if (waiting.delete(command)) handler();
    return () => {
      offered.set(
        command,
        (offered.get(command) ?? []).filter((other) => other !== handler),
      );
    };
  }, [command, enabled]);
}

/**
 * Runs `command` if something on screen offers it, and says whether it did. With `later`, a
 * command nothing offers yet runs as soon as something does, such as after going to its page.
 */
export function runCommand(command: Command, { later = false } = {}): boolean {
  const handler = offered.get(command)?.at(-1);
  if (handler) {
    handler();
    return true;
  }
  if (later) waiting.add(command);
  return false;
}

/** Forgets commands left waiting, as when a test starts afresh. */
export function clearWaitingCommands() {
  waiting.clear();
}

// Inputs that take no typing: a filter chip or a plan step's box keeps focus after a click, and
// the keys should still work there.
const untyped = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
]);

/**
 * Whether a key belongs to where it was pressed rather than to the app: typing in a field, or a
 * menu or dialog that's open, which keep their own keys, as today.
 */
export function isBusy(target: EventTarget | null): boolean {
  if (document.querySelector('dialog[open]')) return true;
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !untyped.has(target.type);
  return (
    target.isContentEditable ||
    ['TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role=menu]') !== null
  );
}
