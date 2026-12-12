import { getMeetingSeriesOptions, listProjectsOptions } from '@duet-lite/contract/react-query';
import type { Project } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import type { CalendarView } from './useCalendar.ts';

/** Every project, for the filter and each meeting's key. The calendar still works without them. */
export function useProjects() {
  const projects = useQuery(listProjectsOptions());
  const byId = new Map<number, Project>((projects.data ?? []).map((p) => [p.id, p]));
  return { list: projects.data ?? [], byId };
}

/** What the calendar is showing, as today's heading says it: `Calendar`, a series, `ACME meetings`. */
export function useCalendarTitle({ filter }: Pick<CalendarView, 'filter'>): string {
  const { byId } = useProjects();
  const series = useQuery({
    ...getMeetingSeriesOptions({ path: { meetingSeriesId: filter?.id ?? 0 } }),
    enabled: filter?.kind === 'series',
  });
  if (filter?.kind === 'series') return series.data?.title ?? 'Series';
  if (filter?.kind === 'project') return `${byId.get(filter.id)?.key ?? 'Project'} meetings`;
  return 'Calendar';
}
