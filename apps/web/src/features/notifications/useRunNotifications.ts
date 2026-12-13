import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { onRun } from '../../lib/live/runs.ts';
import { findNotifier } from '../../platform/index.ts';
import { answers, describeRun } from './describe.ts';

/**
 * A browser notification when Claude finishes, as today's page did, if you've turned them on:
 * once per run, and not while you're reading what it's about.
 */
export function useRunNotifications() {
  const client = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    const notifier = findNotifier();
    if (!notifier) return;
    const shown = new Set<number>();
    return onRun((run) => {
      if (!answers(run) || shown.has(run.id)) return;
      // Nothing to read for a run that won't be shown.
      const choice = notifier.choice();
      if (choice === 'off' || (choice === 'scheduled' && run.scheduleId === null)) return;
      shown.add(run.id);
      void describeRun(client, run).then((note) => {
        const { pathname } = router.state.location;
        const reading =
          document.visibilityState === 'visible' &&
          document.hasFocus() &&
          (pathname === note.place || pathname.startsWith(`${note.place}/`));
        if (reading) return;
        notifier.show(
          {
            title: note.title,
            body: note.body,
            tag: `run-${String(run.id)}`,
            scheduled: run.scheduleId !== null,
          },
          () => {
            router.history.push(note.to);
          },
        );
      });
    });
  }, [client, router]);
}
