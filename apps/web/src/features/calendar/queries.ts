import { getMeetingOptions } from '@duet-lite/contract/react-query';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Marks out of date every answer whose operation's name matches, such as `/meetings?$/i` for
 * every meeting and list of them. Live events do the same once a change is saved; this is for the
 * change the page itself just made, so it shows at once.
 */
export const refresh = (client: QueryClient, operation: RegExp) =>
  client.invalidateQueries({
    predicate: ({ queryKey: [key] }) =>
      typeof key === 'object' &&
      key !== null &&
      operation.test(String((key as { _id?: unknown })._id)),
  });

/** The API said it isn't there. */
export const isGone = (error: unknown) =>
  (error as { error?: { code?: string } } | null)?.error?.code === 'not_found';

/** One meeting. One that isn't there won't be on a second try, so it says so at once. */
export const meetingQuery = (meetingId: number) => ({
  ...getMeetingOptions({ path: { meetingId } }),
  retry: (count: number, error: unknown) => !isGone(error) && count < 3,
});
