import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { isBusy, runCommand, type Command } from './commands.ts';

// Today's single keys, outside a text field (README, "Keys"; V comes with voice).
const commands: Partial<Record<string, Command>> = {
  a: 'prompts',
  q: 'questions',
  j: 'next-task',
  k: 'previous-task',
  c: 'comment',
};
const pages: Partial<Record<string, string>> = { p: '/p', m: '/c', r: '/mem' };

/** The app's keymap, as today's: single letters when not typing. */
export function useShortcuts() {
  const router = useRouter();
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey || isBusy(event.target)) return;
      // ⇧A isn't A, as today; but a `/` that needs ⇧ on some keyboards still counts.
      if (event.shiftKey && /^[a-z]$/i.test(event.key)) return;
      const key = event.key.toLowerCase();
      const { pathname } = router.state.location;
      const command = commands[key];
      const page = pages[key];
      if (command) {
        if (!runCommand(command)) return;
      } else if (page) {
        void router.navigate({ to: page });
      } else if (key === 'n') {
        // On Scheduled, N is a new schedule; everywhere else a new TODO.
        if (pathname === '/s' || pathname.startsWith('/s/')) void router.navigate({ to: '/s/new' });
        else runCommand('new-task');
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
