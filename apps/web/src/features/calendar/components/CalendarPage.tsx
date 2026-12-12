import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/ui/index.ts';
import { addDays } from '../dates.ts';
import { inWeek, useCalendar, weekSearch } from '../useCalendar.ts';
import { useCalendarTitle } from '../useCalendarTitle.ts';
import { AddMeeting } from './AddMeeting.tsx';
import { IconLink } from './IconLink.tsx';
import { WeekGrid } from './WeekGrid.tsx';

/**
 * `#/c`: the week as a time grid, as today. The sidebar lists the same meetings; filtered to a
 * series or project, the grid still shows one week of them, with arrows to move it here.
 */
export function CalendarPage() {
  const { search, week, filter, meetings } = useCalendar();
  const title = useCalendarTitle({ filter });
  const move = (days: number) => weekSearch(addDays(week, days), search);
  const shown = meetings.data ? inWeek(meetings.data, week) : [];
  return (
    <div className="flex flex-col gap-3 px-8 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl">{title}</h1>
        {filter && (
          <IconLink search={move(-7)} label="Previous week">
            <ChevronLeft className="size-4" />
          </IconLink>
        )}
        <span className="font-mono text-2xs tracking-caps text-muted uppercase">
          Week of {week.toLocaleDateString([], { day: 'numeric', month: 'long' })}
        </span>
        {filter && (
          <IconLink search={move(7)} label="Next week">
            <ChevronRight className="size-4" />
          </IconLink>
        )}
        <span className="flex-1" />
        <AddMeeting />
      </div>
      <p className="text-sm text-muted">
        Open a meeting to prepare for it, or after it’s over, to pull the transcript, summarize it
        and follow up on its action items.
      </p>
      {meetings.isPending ? (
        <Note>Loading meetings…</Note>
      ) : meetings.isError ? (
        <Note>
          Couldn’t load the meetings.{' '}
          <Button variant="link" onClick={() => void meetings.refetch()}>
            Try again
          </Button>
        </Note>
      ) : (
        <>
          {shown.length === 0 && (
            <Note>
              {filter
                ? 'None of these meetings are in this week. They’re listed on the left.'
                : 'No meetings this week.'}
            </Note>
          )}
          <div className="overflow-x-auto">
            <WeekGrid meetings={shown} week={week} search={search} />
          </div>
        </>
      )}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-sm text-body">
      {children}
    </p>
  );
}
