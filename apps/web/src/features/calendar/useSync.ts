import {
  createCalendarSyncMutation,
  getSettingsOptions,
  listCalendarSyncsOptions,
  listCalendarSyncsQueryKey,
  updateCalendarSyncMutation,
} from '@duet-lite/contract/react-query';
import type { CalendarSync } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useToast } from '../../components/ui/index.ts';
import { addDays } from './dates.ts';

/** What went wrong, in the API's own words, which are safe to show. */
export const problem = (error: unknown) =>
  (error as { error?: { message?: string } } | null)?.error?.message ?? 'Something went wrong.';

/** The last sync that read all of `week` and finished. */
export function lastSynced(syncs: CalendarSync[], week: Date): CalendarSync | undefined {
  const [from, to] = [week.getTime(), addDays(week, 7).getTime()];
  return syncs.find(
    (sync) => sync.status === 'done' && Date.parse(sync.from) <= from && Date.parse(sync.to) >= to,
  );
}

/** Whether to sync `week` on its own as it opens, as `calendarSyncMinutes` says. */
export function isStale(last: CalendarSync | undefined, minutes: number, now = Date.now()) {
  if (minutes <= 0) return false;
  const at = last?.finishedAt ?? last?.createdAt;
  return !at || now - Date.parse(at) > minutes * 60_000;
}

// The weeks this page has synced on its own, so an open week asks once, as today.
const autoSynced = new Set<number>();

/**
 * The calendar's syncs: the one running, the last that covered `week`, and starting or stopping
 * one. A week synced longer ago than the user's setting syncs again when it opens.
 */
export function useSync(week: Date, auto: boolean) {
  const client = useQueryClient();
  const toast = useToast();
  const syncs = useQuery(listCalendarSyncsOptions());
  const settings = useQuery(getSettingsOptions());
  const refresh = () => client.invalidateQueries({ queryKey: listCalendarSyncsQueryKey() });
  const start = useMutation({ ...createCalendarSyncMutation(), onSettled: refresh });
  const stop = useMutation({
    ...updateCalendarSyncMutation(),
    onSettled: refresh,
    onError: (error) => {
      toast(problem(error));
    },
  });
  const running = syncs.data?.find((sync) => sync.status === 'running');
  const last = syncs.data && lastSynced(syncs.data, week);
  const range = { from: week.toISOString(), to: addDays(week, 7).toISOString() };

  const minutes = settings.data?.calendarSyncMinutes;
  const due =
    auto &&
    syncs.isSuccess &&
    minutes !== undefined &&
    !running &&
    !start.isPending &&
    !autoSynced.has(week.getTime()) &&
    isStale(last, minutes);
  useEffect(() => {
    // Checked again here: StrictMode runs an effect twice from the same render.
    if (!due || autoSynced.has(week.getTime())) return;
    autoSynced.add(week.getTime());
    // On its own, a failure isn't worth a toast: the status line says so.
    start.mutate({ body: range });
  });

  return {
    syncs,
    running,
    last,
    // The newest, when it failed: today's line says so until the next one.
    failed: syncs.data?.[0]?.status === 'failed' ? syncs.data[0] : undefined,
    start: () => {
      start.mutate(
        { body: range },
        {
          onError: (error) => {
            toast(problem(error));
          },
        },
      );
    },
    starting: start.isPending,
    stop: () => {
      if (running)
        stop.mutate({ path: { calendarSyncId: running.id }, body: { status: 'stopped' } });
    },
  };
}
