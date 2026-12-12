import type { Meeting } from '@duet-lite/contract/types';
import {
  getMeetingOptions,
  listMeetingSeriesMeetingsOptions,
  listMeetingsOptions,
  listProjectMeetingsOptions,
} from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearch } from '@tanstack/react-router';
import { addDays, parseYmd, weekStart, ymd } from './dates.ts';

/**
 * What the calendar shows, in the address as today: `#/c` this week, `#/c?w=2026-12-07` another,
 * `?series=1` one series' meetings and `?project=3` one project's, whatever their week.
 */
export type CalendarSearch = { w?: string; project?: number; series?: number };

const id = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

/** The route's search, from whatever the address holds. Anything it doesn't know is dropped. */
export function calendarSearch(search: Record<string, unknown>): CalendarSearch {
  const week = typeof search['w'] === 'string' ? parseYmd(search['w']) : null;
  const series = id(search['series']);
  // One filter at a time, as today: a series is narrower than a project.
  const project = series ? undefined : id(search['project']);
  return {
    ...(week && { w: ymd(weekStart(week)) }),
    ...(project && { project }),
    ...(series && { series }),
  };
}

/** The search for `week`, leaving it out when it's this week, so today's address stays `#/c`. */
export const weekSearch = (week: Date, rest: CalendarSearch = {}): CalendarSearch => {
  const w = ymd(weekStart(week));
  return { ...rest, w: w === ymd(weekStart(new Date())) ? undefined : w };
};

export type CalendarView = {
  search: CalendarSearch;
  week: Date;
  filter: { kind: 'series' | 'project'; id: number } | null;
  meetings: ReturnType<typeof useQuery<Meeting[]>>;
};

/** The week and filter in the address, and the meetings they show. */
export function useCalendar(): CalendarView {
  // Not strict: the sidebar's list reads it on a meeting's page too, where there's none.
  const search = calendarSearch(useSearch({ strict: false }));
  // A meeting opened from a link, with no week in the address, shows its own week, as today.
  const { meetingId } = useParams({ strict: false });
  const open = useQuery({
    ...getMeetingOptions({ path: { meetingId: Number(meetingId) } }),
    enabled: meetingId !== undefined && !search.w && !search.series && !search.project,
  });
  const week = weekStart(
    (search.w && parseYmd(search.w)) ||
      (open.isEnabled && open.data ? new Date(open.data.startsAt) : new Date()),
  );
  const filter = search.series
    ? ({ kind: 'series', id: search.series } as const)
    : search.project
      ? ({ kind: 'project', id: search.project } as const)
      : null;
  const options =
    filter?.kind === 'series'
      ? listMeetingSeriesMeetingsOptions({ path: { meetingSeriesId: filter.id } })
      : filter?.kind === 'project'
        ? listProjectMeetingsOptions({ path: { projectId: filter.id } })
        : listMeetingsOptions({
            query: { from: week.toISOString(), to: addDays(week, 7).toISOString() },
          });
  const meetings = useQuery<Meeting[]>(options as Parameters<typeof useQuery<Meeting[]>>[0]);
  return { search, week, filter, meetings };
}

/** The meetings that start in the week of `week`. */
export const inWeek = (meetings: Meeting[], week: Date) => {
  const from = week.getTime();
  const to = addDays(week, 7).getTime();
  return meetings.filter((meeting) => {
    const start = Date.parse(meeting.startsAt);
    return start >= from && start < to;
  });
};
