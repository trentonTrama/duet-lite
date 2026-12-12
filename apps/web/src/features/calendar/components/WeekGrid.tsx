import type { Meeting } from '@duet-lite/contract/types';
import { Link } from '@tanstack/react-router';
import { cn } from '../../../lib/cn.ts';
import { addDays, sameDay, time } from '../dates.ts';
import type { CalendarSearch } from '../useCalendar.ts';
import { useProjects } from '../useCalendarTitle.ts';
import { MeetingMarks } from './MeetingMarks.tsx';

const HOUR = 44; // px, as today's grid

const hours = (date: Date) => date.getHours() + date.getMinutes() / 60;

/** The hours the grid shows: 8 to 18, or wider to take in every meeting of the week. */
export function hourRange(meetings: Meeting[]): [number, number] {
  let [first, last] = [8, 18];
  for (const m of meetings) {
    const start = new Date(m.startsAt);
    const end = new Date(m.endsAt);
    first = Math.min(first, start.getHours());
    // A meeting that ends on the next day runs to midnight.
    last = Math.max(last, sameDay(start, end) ? Math.ceil(hours(end)) : 24);
  }
  return [first, Math.min(24, Math.max(last, first + 1))];
}

/** Side by side when they overlap: each meeting's lane, and how many lanes there are. */
export function lanes(meetings: Meeting[]): { lane: Map<number, number>; count: number } {
  const ends: string[] = [];
  const lane = new Map<number, number>();
  for (const m of [...meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    let free = ends.findIndex((end) => end <= m.startsAt);
    if (free < 0) free = ends.push('') - 1;
    ends[free] = m.endsAt;
    lane.set(m.id, free);
  }
  return { lane, count: Math.max(1, ends.length) };
}

/**
 * Today's time grid: Monday to Friday, and the weekend when something's on it. Each meeting is a
 * link to its page, placed by its time, with all-day ones along the top.
 */
export function WeekGrid({
  meetings,
  week,
  search,
}: {
  meetings: Meeting[];
  week: Date;
  search: CalendarSearch;
}) {
  const timed = meetings.filter((m) => !m.isAllDay);
  const [first, last] = hourRange(timed);
  const height = (last - first) * HOUR;
  const days = [...Array(7).keys()]
    .map((i) => addDays(week, i))
    .filter((date, i) => i < 5 || meetings.some((m) => sameDay(new Date(m.startsAt), date)));
  const { byId } = useProjects();
  const now = new Date();

  const event = (m: Meeting, style: React.CSSProperties, short: boolean) => (
    <Link
      key={m.id}
      to="/c/$meetingId"
      params={{ meetingId: String(m.id) }}
      search={search}
      style={style}
      className={cn(
        'absolute flex flex-col gap-0.5 overflow-hidden rounded-sm border px-1.5 text-left shadow-xs outline-none hover:border-border-strong hover:bg-paper-1 focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-focus',
        short ? 'justify-center' : 'py-1',
        Date.parse(m.endsAt) < now.getTime() ? 'bg-paper-1 text-muted' : 'bg-card',
        m.isUnread ? 'border-ink-500' : 'border-border',
        m.isCancelled && 'line-through',
      )}
    >
      <span
        className={cn(
          'truncate text-xs leading-tight',
          m.isUnread ? 'font-semibold text-strong' : 'font-medium',
        )}
      >
        {m.title}
      </span>
      {/* Too short to show its time, it still says it to a screen reader. */}
      <span className={short ? 'sr-only' : 'font-mono text-3xs text-muted'}>
        {m.isAllDay ? 'ALL DAY' : `${time(new Date(m.startsAt))}–${time(new Date(m.endsAt))}`}
      </span>
      {!short && <MeetingMarks meeting={m} project={byId.get(m.projectId ?? 0)} />}
    </Link>
  );

  return (
    <div
      className="grid min-w-[560px] gap-px"
      style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(0, 1fr))` }}
    >
      <div aria-hidden className="pt-15">
        <div className="relative" style={{ height }}>
          {[...Array(last - first).keys()].map((i) => (
            <span
              key={i}
              className="absolute right-2 -translate-y-1/2 font-mono text-3xs text-muted"
              style={{ top: i * HOUR }}
            >
              {String(first + i).padStart(2, '0')}:00
            </span>
          ))}
        </div>
      </div>
      {days.map((date) => {
        const today = sameDay(date, now);
        const mine = timed.filter((m) => sameDay(new Date(m.startsAt), date));
        const allDay = meetings.filter((m) => m.isAllDay && sameDay(new Date(m.startsAt), date));
        const { lane, count } = lanes(mine);
        const nowTop = (hours(now) - first) * HOUR;
        return (
          <section
            key={date.toISOString()}
            aria-label={date.toLocaleDateString([], {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          >
            <h2
              className={cn(
                'flex h-8 items-baseline justify-center gap-1 font-mono text-2xs tracking-caps uppercase',
                today ? 'text-strong' : 'text-muted',
              )}
            >
              {date.toLocaleDateString([], { weekday: 'short' })}
              <b className={cn('text-sm', today && 'rounded-full bg-ink-900 px-1.5 text-paper-0')}>
                {date.getDate()}
              </b>
            </h2>
            <div className="flex h-7 flex-col gap-0.5 overflow-hidden">
              {allDay.map((m) => event(m, { position: 'static' }, true))}
            </div>
            <div
              className={cn('relative border-l border-border-subtle', today && 'bg-paper-1')}
              style={{ height }}
            >
              {[...Array(last - first).keys()].map((i) => (
                <div
                  key={i}
                  aria-hidden
                  className="absolute inset-x-0 border-t border-border-subtle"
                  style={{ top: i * HOUR }}
                />
              ))}
              {today && nowTop >= 0 && nowTop <= height && (
                <div
                  aria-hidden
                  className="absolute inset-x-0 z-[1] border-t-2 border-ink-900"
                  style={{ top: nowTop }}
                />
              )}
              {mine.map((m) => {
                const start = new Date(m.startsAt);
                const end = new Date(m.endsAt);
                const top = (hours(start) - first) * HOUR;
                const span = sameDay(start, end) ? hours(end) - hours(start) : last - hours(start);
                const h = Math.max(18, span * HOUR - 2);
                const at = lane.get(m.id) ?? 0;
                return event(
                  m,
                  { top, height: h, left: `${(at / count) * 100}%`, width: `${100 / count}%` },
                  h < 36,
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
