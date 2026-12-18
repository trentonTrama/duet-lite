import { listMeetingPeopleOptions } from '@duet-lite/contract/react-query';
import type { Attendee, Meeting } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, ExternalLink, MapPin, Mic, Repeat } from 'lucide-react';
import { Badge, Tag } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { time } from '../dates.ts';
import { personOf } from './actions/owners.ts';
import { useNow } from '../useNow.ts';
import { relative } from './when.ts';

const SHOWN = 14; // people, as today, before "+3 more"

/** When it is and how to join, as today's line under the title. */
export function MeetingWhen({ meeting }: { meeting: Meeting }) {
  const now = useNow();
  const start = new Date(meeting.startsAt);
  const mono = 'font-mono text-2xs tracking-caps uppercase';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-body">
      <b className="font-semibold text-strong">
        {start.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
      </b>
      <span className={mono}>
        {meeting.isAllDay ? 'All day' : `${time(start)} – ${time(new Date(meeting.endsAt))}`}
      </span>
      <span className="text-muted">{relative(meeting, now)}</span>
      {meeting.isCancelled && <Badge tone="warning">No longer on your calendar</Badge>}
      {meeting.joinUrl && /^https?:\/\//.test(meeting.joinUrl) && (
        <a
          href={meeting.joinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-link underline decoration-accent-300 underline-offset-2"
        >
          Join
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      )}
      {meeting.location && (
        <span className="inline-flex items-center gap-1">
          <MapPin aria-label="Where" className="size-3.5" />
          {meeting.location}
        </span>
      )}
      {meeting.recording && (
        <span className="inline-flex items-center gap-1">
          <Mic aria-hidden className="size-3.5" />
          {meeting.recording.source} recording
          {meeting.recording.hasTranscript && ' with transcript'}
        </span>
      )}
      {meeting.source !== 'calendar' && (
        <span className="text-muted">
          {meeting.source === 'manual' ? 'added here' : 'from a recording, not on your calendar'}
        </span>
      )}
    </div>
  );
}

const answer = (person: Attendee) =>
  [person.email, person.response].filter(Boolean).join(' · ') || undefined;

/**
 * Who's invited: accepted marked, maybe with a ?, declined struck through, as today. Each but the
 * user opens their page in People.
 */
export function MeetingPeople({ meeting }: { meeting: Meeting }) {
  const { attendees } = meeting;
  const people = useQuery({
    ...listMeetingPeopleOptions({ path: { meetingId: meeting.id } }),
    enabled: attendees.length > 0,
  });
  if (attendees.length === 0) return null;
  return (
    <ul aria-label="Invited" className="flex flex-wrap items-center gap-1.5">
      {attendees.slice(0, SHOWN).map((person, i) => {
        const found = person.isSelf ? undefined : personOf(person, people.data ?? []);
        const name = person.name ?? person.email ?? 'Someone';
        return (
          <li key={`${person.email ?? person.name ?? ''}-${i}`}>
            <Tag
              title={answer(person)}
              className={cn(
                person.isSelf && 'font-semibold text-strong',
                person.response === 'declined' && 'text-muted line-through',
              )}
            >
              {found ? (
                <Link
                  to="/people/$personId"
                  params={{ personId: String(found.id) }}
                  className="hover:text-strong hover:underline"
                >
                  {name}
                </Link>
              ) : (
                name
              )}
              {person.response === 'accepted' && <Check aria-label="accepted" className="size-3" />}
              {person.response === 'tentative' && <span aria-label="maybe">?</span>}
              {person.response === 'declined' && <span className="sr-only">, declined</span>}
            </Tag>
          </li>
        );
      })}
      {attendees.length > SHOWN && (
        <li className="text-xs text-muted">+{attendees.length - SHOWN} more</li>
      )}
    </ul>
  );
}

/** **🔁 Series**: every meeting in it, in the calendar. */
export function SeriesLink({ seriesId, count }: { seriesId: number; count: number | undefined }) {
  return (
    <Link
      to="/c"
      search={{ series: seriesId }}
      className="inline-flex items-center gap-1.5 text-sm text-link underline decoration-accent-300 underline-offset-2"
    >
      <Repeat aria-hidden className="size-4" />
      Series
      {count !== undefined && ` · ${count} meeting${count === 1 ? '' : 's'}`}
    </Link>
  );
}
