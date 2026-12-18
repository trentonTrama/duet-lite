import type { ChangedEvent } from '@duet-lite/contract/types';
import { zServerEvent } from '@duet-lite/contract/zod';
import { getHealthQueryKey } from '@duet-lite/contract/react-query';
import { matchQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { holds, runChanged, runOwners } from './holds.ts';
import { announceRun } from './runs.ts';

// The longest wait between tries once the stream is closed for good.
const maxWait = 30_000;
// A run in one of these won't report again.
const finished = new Set(['done', 'failed', 'stopped', 'interrupted']);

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
    let waiting = false;
    // A run reports often while it works; what shows whether it's going changes only with status.
    const statuses = new Map<number, string>();

    // A read that failed and never had an answer is left as it is: reading it again would put the page back to
    // loading and take away its error and Try again, while the change says nothing about whether it would work now.
    const refresh = (event: ChangedEvent, also?: RegExp) =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey, state }) =>
          (state.status !== 'error' || state.data !== undefined) &&
          (holds(queryKey, event) || (also !== undefined && holds(queryKey, event, also))),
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
      announceRun(run);
      const moved = statuses.get(run.id) !== run.status;
      if (finished.has(run.status)) statuses.delete(run.id);
      else statuses.set(run.id, run.status);
      return refresh(runChanged(run), moved ? runOwners : undefined);
    };

    const connect = () => {
      waiting = false;
      source = new EventSource('/api/events');
      source.addEventListener('open', () => {
        tries = 0;
        // A read still on its way may have started before the drop, so it starts again.
        if (dropped) void queryClient.invalidateQueries();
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
        waiting = true;
        retry = setTimeout(connect, Math.min(maxWait, 1000 * 2 ** tries++));
      });
    };

    // Once the server answers again, there's no point waiting out the rest of the gap.
    const healthy = queryClient.getQueryCache().subscribe((event) => {
      if (!waiting || event.type !== 'updated' || event.action.type !== 'success') return;
      if (!matchQuery({ queryKey: getHealthQueryKey() }, event.query)) return;
      clearTimeout(retry);
      connect();
    });

    connect();
    return () => {
      healthy();
      clearTimeout(retry);
      source?.close();
    };
  }, [queryClient]);
}
