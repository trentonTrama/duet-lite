import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { isBusy, runCommand, type Command } from './commands.ts';

// Today's single keys, outside a text field (README, "Keys"; V comes with voice).
const commands: Partial<Record<string, Command>> = {
  a: 'prompts',
  q: 'questions',
  c: 'comment',
};
// J and K move through the TODO list; from another page they go to it first, as today's did.
const moves: Partial<Record<string, Command>> = { j: 'next-task', k: 'previous-task' };
const pages: Partial<Record<string, string>> = { p: '/p', m: '/c', r: '/mem' };

/** The app's keymap, as today's: ⌘K from anywhere, and single letters when not typing. */
export function useShortcuts() {
  const router = useRouter();
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      // Held down, only J and K go on, as today; the rest would open things over and over.
      if (event.repeat && !['j', 'k'].includes(event.key)) return;
      const mod = event.metaKey || event.ctrlKey;
      // ⌘K works even from a field, as today, but not over another dialog.
      if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        // Kept from the browser either way, so it doesn't take focus out of an open dialog.
        event.preventDefault();
        if (!document.querySelector('dialog[open]')) runCommand('jump');
        return;
      }
      if (mod || event.altKey || isBusy(event.target)) return;
      // ⇧A isn't A, as today; but a `/` that needs ⇧ on some keyboards still counts.
      if (event.shiftKey && /^[a-z]$/i.test(event.key)) return;
      const key = event.key.toLowerCase();
      const { pathname } = router.state.location;
      const command = commands[key];
      const page = pages[key];
      const move = moves[key];
      if (command) {
        if (!runCommand(command)) return;
      } else if (move) {
        if (!runCommand(move, { later: true })) void router.navigate({ to: '/' });
      } else if (page) {
        void router.navigate({ to: page });
      } else if (key === 'n') {
        // On Scheduled, N is a new schedule; everywhere else a new TODO.
        if (pathname === '/s' || pathname.startsWith('/s/')) void router.navigate({ to: '/s/new' });
        else runCommand('new-task');
      } else if (key === 'v') {
        // A new TODO by voice: the form, with dictation started in the description. Not on
        // Scheduled, as today.
        if (pathname === '/s' || pathname.startsWith('/s/')) return;
        if (!runCommand('voice-task')) return;
      } else if (key === '/') {
        // The filter is above the TODO list, which only some pages show.
        if (!runCommand('filter', { later: true })) void router.navigate({ to: '/' });
      } else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', keys);
    return () => {
      document.removeEventListener('keydown', keys);
    };
  }, [router]);
}
