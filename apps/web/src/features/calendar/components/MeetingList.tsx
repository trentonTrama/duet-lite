import type { Meeting } from '@duet-lite/contract/types';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Select } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { addDays, day, sameDay, time, weekRange } from '../dates.ts';
import { inWeek, useCalendar, weekSearch, type CalendarView } from '../useCalendar.ts';
import { useCalendarTitle, useProjects } from '../useCalendarTitle.ts';
import { useSync } from '../useSync.ts';
import { AddMeeting } from './AddMeeting.tsx';
import { IconLink } from './IconLink.tsx';
import { SyncButton, SyncLine } from './SyncStatus.tsx';
import { MeetingMarks } from './MeetingMarks.tsx';
import { useNow } from '../useNow.ts';

/**
 * The sidebar's list on the calendar, as today: the week's meetings day by day, or a series' or
 * project's, upcoming then past.
 */
export function MeetingList() {
  const view = useCalendar();
  const { search, week, filter, meetings } = view;
  const navigate = useNavigate();
  const projects = useProjects();
  const sync = useSync(week, !filter);
  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-border bg-paper-1 p-3">
        <ListHeading view={view} sync={sync} />
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Select
              size="sm"
              aria-label="Project"
              value={search.project ?? ''}
              onChange={(event) => {
                const project = Number(event.target.value) || undefined;
                void navigate({ to: '/c', search: project ? { project } : weekSearch(week) });
              }}
            >
              <option value="">All projects</option>
              {projects.list
                .filter((p) => p.status !== 'done' || p.id === search.project)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.key} · {p.title}
                  </option>
                ))}
            </Select>
          </div>
          <AddMeeting compact />
        </div>
        {!filter && <SyncLine sync={sync} />}
      </div>
      {meetings.isPending ? (
        <Note>Loading meetings…</Note>
      ) : meetings.isError ? (
        <Note>
          Couldn’t load the meetings.{' '}
          <Button variant="link" onClick={() => void meetings.refetch()}>
            Try again
          </Button>
        </Note>
      ) : filter ? (
        <Filtered meetings={meetings.data} onProject={filter.kind === 'project'} />
      ) : (
        <Week
          meetings={inWeek(meetings.data, week)}
          week={week}
          synced={!sync.syncs.isSuccess || Boolean(sync.last)}
        />
      )}
    </div>
  );
}

function ListHeading({
  view: { search, week, filter },
  sync,
}: {
  view: CalendarView;
  sync: ReturnType<typeof useSync>;
}) {
  const title = useCalendarTitle({ filter });
  if (filter)
    return (
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate text-md">
          {filter.kind === 'series' ? title : 'All meetings'}
        </h2>
        <IconLink search={weekSearch(week)} label="Clear the filter">
          <X className="size-4" />
        </IconLink>
      </div>
    );
  const move = (days: number) => weekSearch(addDays(week, days), { ...search, w: undefined });
  return (
    <div className="flex items-center gap-1">
      <IconLink search={move(-7)} label="Previous week">
        <ChevronLeft className="size-4" />
      </IconLink>
      <h2 className="font-mono text-xs tracking-caps whitespace-nowrap text-strong uppercase">
        {weekRange(week)}
      </h2>
      <IconLink search={move(7)} label="Next week">
        <ChevronRight className="size-4" />
      </IconLink>
      <Link
        to="/c"
        search={weekSearch(new Date())}
        className="ml-1 rounded-md px-2 py-1 text-sm text-body outline-none hover:bg-sunk hover:text-strong focus-visible:ring-3 focus-visible:ring-focus"
      >
        Today
      </Link>
      <span className="flex-1" />
      <SyncButton sync={sync} />
    </div>
  );
}

// `synced` is true until the syncs say otherwise, so the hint to sync never shows by mistake.
function Week({ meetings, week, synced }: { meetings: Meeting[]; week: Date; synced: boolean }) {
  const days = [...Array(7).keys()]
    .map((i) => addDays(week, i))
    .map((date) => ({ date, list: meetings.filter((m) => sameDay(new Date(m.startsAt), date)) }))
    .filter(({ list }) => list.length > 0);
  if (days.length === 0)
    return (
      <Note>
        {synced
          ? 'No meetings this week.'
          : 'No meetings this week yet. Sync to pull them from your calendar.'}
      </Note>
    );
  return days.map(({ date, list }) => (
    <section key={date.toISOString()} aria-label={day(date)}>
      <DayHeading today={sameDay(date, new Date())}>{day(date)}</DayHeading>
      <Rows meetings={list} />
    </section>
  ));
}

function Filtered({ meetings, onProject }: { meetings: Meeting[]; onProject: boolean }) {
  const now = useNow().getTime();
  const upcoming = meetings.filter((m) => Date.parse(m.endsAt) >= now);
  const past = meetings.filter((m) => Date.parse(m.endsAt) < now).reverse();
  if (meetings.length === 0)
    return (
      <Note>
        No meetings found.
        {onProject && ' Link a meeting or a whole series to this project from the meeting page.'}
      </Note>
    );
  const groups: [string, Meeting[]][] = [
    ['Upcoming', upcoming],
    ['Past', past],
  ];
  return groups.map(
    ([label, list]) =>
      list.length > 0 && (
        <section key={label} aria-label={label}>
          <DayHeading>{label}</DayHeading>
          <Rows meetings={list} dated />
        </section>
      ),
  );
}

function Rows({ meetings, dated = false }: { meetings: Meeting[]; dated?: boolean }) {
  const { meetingId } = useParams({ strict: false });
  const { search } = useCalendar();
  const { byId } = useProjects();
  return (
    <ul>
      {meetings.map((m) => {
        const past = Date.parse(m.endsAt) < Date.now();
        return (
          <li key={m.id}>
            <Link
              to="/c/$meetingId"
              params={{ meetingId: String(m.id) }}
              search={search}
              aria-current={meetingId === String(m.id) ? 'page' : undefined}
              className="flex flex-col gap-0.5 border-b border-border-subtle px-3 py-2 outline-none hover:bg-paper-0 focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-inset aria-[current=page]:bg-paper-0"
            >
              <span className="flex items-baseline gap-2">
                <span className="w-11 shrink-0 font-mono text-2xs text-muted">
                  {m.isAllDay ? 'ALL DAY' : time(new Date(m.startsAt))}
                </span>
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-sm',
                    m.isUnread ? 'font-semibold text-strong' : past ? 'text-muted' : 'text-body',
                    m.isCancelled && 'line-through',
                  )}
                >
                  {m.title}
                </span>
                {m.isUnread && <span className="sr-only">, unread</span>}
              </span>
              <span className="flex items-center gap-2 pl-13">
                {dated && (
                  <span className="font-mono text-3xs tracking-caps text-muted uppercase">
                    {day(new Date(m.startsAt))}
                  </span>
                )}
                <MeetingMarks meeting={m} project={byId.get(m.projectId ?? 0)} people />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function DayHeading({ today = false, children }: { today?: boolean; children: ReactNode }) {
  return (
    <h3
      className={cn(
        'flex items-center gap-1.5 px-3 pt-3 pb-1 font-mono text-2xs tracking-caps uppercase',
        today ? 'text-strong' : 'text-muted',
      )}
    >
      {today && <span aria-hidden className="size-1.5 rounded-full bg-ink-900" />}
      {children}
      {today && <span className="sr-only">, today</span>}
    </h3>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-center text-sm text-muted">{children}</p>;
}
