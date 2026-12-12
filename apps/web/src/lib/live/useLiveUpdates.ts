import type { ChangedEvent } from '@duet-lite/contract/types';
import { zServerEvent } from '@duet-lite/contract/zod';
import { getHealthQueryKey } from '@duet-lite/contract/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { holds, runChanged, runOwners } from './holds.ts';

// The longest wait between tries once the stream is closed for good.
const maxWait = 30_000;

/**
 * Keeps what's on screen up to date: each event the server sends reads again the answers that
 * may hold what changed. While the stream is down nothing is heard, so once it's back everything
 * is read again. Text being typed is safe: a refresh changes saved data, never a draft (`useDraft`).
 */
export function useLiveUpdates() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    let dropped = false;
    // A run reports often while it works; what shows whether it's going changes only with status.
    const statuses = new Map<number, string>();

    const refresh = (event: ChangedEvent, also?: RegExp) =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey }) =>
          holds(queryKey, event) || (also !== undefined && holds(queryKey, event, also)),
      });

    const read = ({ data }: MessageEvent<string>) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        parsed = undefined;
      }
      const event = zServerEvent.safeParse(parsed);
      // Something changed, but what isn't clear, so everything is read again.
      if (!event.success) return queryClient.invalidateQueries();
      if (event.data.type === 'changed') return refresh(event.data);
      const { run } = event.data;
      const moved = statuses.get(run.id) !== run.status;
      statuses.set(run.id, run.status);
      return refresh(runChanged(run), moved ? runOwners : undefined);
    };

    const connect = () => {
      source = new EventSource('/api/events');
      source.addEventListener('open', () => {
        tries = 0;
        // Reads already on their way started after the drop, so they can finish.
        if (dropped) void queryClient.invalidateQueries(undefined, { cancelRefetch: false });
        dropped = false;
      });
      // Each message's `event` name is its `type`, so neither comes as a plain `message`.
      for (const type of ['changed', 'run']) {
        source.addEventListener(type, (message) => {
          void read(message as MessageEvent<string>);
        });
      }
      source.addEventListener('error', () => {
        // A stream that drops, or can't be had, is the first sign the server may be gone: check
        // now, not at the next regular check. Each time, since the first may beat the server going.
        // A check already on its way is left to finish, or quick drops would keep restarting it.
        void queryClient.invalidateQueries(
          { queryKey: getHealthQueryKey() },
          { cancelRefetch: false },
        );
        dropped = true;
        // The browser tries again by itself, unless the answer was one it won't retry.
        if (source?.readyState !== EventSource.CLOSED) return;
        source.close();
        retry = setTimeout(connect, Math.min(maxWait, 1000 * 2 ** tries++));
      });
    };

    connect();
    return () => {
      clearTimeout(retry);
      source?.close();
    };
  }, [queryClient]);
}
