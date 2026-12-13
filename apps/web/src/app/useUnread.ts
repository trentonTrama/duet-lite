import { listMeetingsOptions, listTasksOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { showUnread } from '../platform/index.ts';

/**
 * Keeps the unread count in the page's title, as today: TODOs and meetings with something new,
 * each once. The desktop app counts the same for the Dock itself.
 */
export function useUnread() {
  const tasks = useQuery(listTasksOptions());
  const meetings = useQuery(listMeetingsOptions());
  const count =
    (tasks.data?.filter(({ isUnread }) => isUnread).length ?? 0) +
    (meetings.data?.filter(({ isUnread }) => isUnread).length ?? 0);
  useEffect(() => {
    showUnread(count);
  }, [count]);
}
