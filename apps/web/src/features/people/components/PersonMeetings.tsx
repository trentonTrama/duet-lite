import { listPersonMeetingsOptions } from '@duet-lite/contract/react-query';
import type { Person } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { LoadError, Loading } from '../../../components/ui/index.ts';
import { formatWhen } from '../../../lib/format.ts';

/** The meetings they were invited to, latest first, each opening on the calendar. */
export function PersonMeetings({ person }: { person: Person }) {
  const heading = useId();
  const meetings = useQuery(listPersonMeetingsOptions({ path: { personId: person.id } }));
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h2 id={heading} className="text-lg">
        Meetings
      </h2>
      {meetings.isPending ? (
        <Loading>Loading their meetings…</Loading>
      ) : !meetings.data ? (
        <LoadError
          error={meetings.error}
          what="Couldn’t load their meetings."
          onRetry={() => void meetings.refetch()}
        />
      ) : meetings.data.length === 0 ? (
        <p className="text-sm text-muted">No meetings with them on your calendar.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle">
          {meetings.data.map((meeting) => (
            <li key={meeting.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <Link
                to="/c/$meetingId"
                params={{ meetingId: String(meeting.id) }}
                search={{}}
                className="text-sm text-strong underline decoration-accent-300 underline-offset-2 hover:text-link"
              >
                {meeting.title || 'Untitled meeting'}
              </Link>
              <span className="font-mono text-2xs text-muted">{formatWhen(meeting.startsAt)}</span>
              {meeting.isCancelled && <span className="text-xs text-muted">cancelled</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
