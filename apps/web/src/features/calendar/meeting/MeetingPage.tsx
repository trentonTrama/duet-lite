import {
  deleteMeetingMutation,
  listMeetingRunsOptions,
  listMeetingSeriesMeetingsOptions,
} from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ChevronLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button, Dialog, Markdown, useToast } from '../../../components/ui/index.ts';
import { Cost } from '../../spend/index.ts';
import { day } from '../dates.ts';
import { isGone, meetingQuery, refresh } from '../queries.ts';
import { useCalendar } from '../useCalendar.ts';
import { problem } from '../useSync.ts';
import { MeetingActions } from './MeetingActions.tsx';
import { MeetingPeople, MeetingWhen, SeriesLink } from './MeetingDetails.tsx';
import { MeetingProject } from './MeetingProject.tsx';
import { MeetingTabs } from './MeetingTabs.tsx';

/** `#/c/7`: one meeting, as today's meeting page. */
export function MeetingPage() {
  const { meetingId = '' } = useParams({ strict: false });
  const meeting = useQuery(meetingQuery(Number(meetingId)));
  if (meeting.isPending) return <Frame title="Meeting">Loading the meeting…</Frame>;
  if (meeting.isError) {
    const gone = isGone(meeting.error);
    return (
      <Frame title={gone ? 'Meeting not found' : 'Meeting'}>
        {gone ? (
          'It may have been removed from your calendar.'
        ) : (
          <>
            Couldn’t load the meeting.{' '}
            <Button variant="link" onClick={() => void meeting.refetch()}>
              Try again
            </Button>
          </>
        )}
      </Frame>
    );
  }
  // Keyed, so what's typed or open on one meeting doesn't carry over to the next.
  return <MeetingView key={meeting.data.id} meeting={meeting.data} />;
}

function Frame({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const { search } = useCalendar();
  return (
    <div className="flex max-w-4xl flex-col gap-4 px-8 py-6">
      <div className="flex items-center gap-2">
        <Link
          to="/c"
          search={search}
          aria-label="Back to the calendar"
          className="inline-flex size-8 items-center justify-center rounded-md text-body outline-none hover:bg-sunk hover:text-strong focus-visible:ring-3 focus-visible:ring-focus"
        >
          <ChevronLeft className="size-4" />
        </Link>
        <h1 className="min-w-0 text-2xl">{title}</h1>
      </div>
      {typeof children === 'string' ? <p className="text-sm text-body">{children}</p> : children}
    </div>
  );
}

function MeetingView({ meeting }: { meeting: Meeting }) {
  const series = useQuery({
    ...listMeetingSeriesMeetingsOptions({ path: { meetingSeriesId: meeting.seriesId ?? 0 } }),
    enabled: meeting.seriesId !== null,
  });
  // Every run on it: agenda, prep, summary and the replies in its threads.
  const runs = useQuery(listMeetingRunsOptions({ path: { meetingId: meeting.id } }));
  return (
    <Frame
      title={<span className={meeting.isCancelled ? 'line-through' : ''}>{meeting.title}</span>}
    >
      <MeetingWhen meeting={meeting} />
      <MeetingPeople attendees={meeting.attendees} />
      <div className="flex flex-wrap items-center gap-4">
        {meeting.seriesId !== null && (
          <SeriesLink seriesId={meeting.seriesId} count={series.data?.length} />
        )}
        <MeetingProject meeting={meeting} />
        {meeting.source === 'manual' && <DeleteMeeting meeting={meeting} />}
        {runs.data && <Cost runs={runs.data} label="AI on this meeting" />}
      </div>
      <MeetingActions meeting={meeting} />
      <MeetingTabs meeting={meeting} />
      {meeting.description && (
        <details className="rounded-lg border border-border-subtle bg-card p-3">
          <summary className="cursor-pointer text-sm font-medium text-strong">
            Invite description
          </summary>
          <Markdown>{meeting.description}</Markdown>
        </details>
      )}
      {series.data && <AlsoInSeries meeting={meeting} meetings={series.data} />}
    </Frame>
  );
}

/** The next meeting in the series and the last five, as today. */
function AlsoInSeries({ meeting, meetings }: { meeting: Meeting; meetings: Meeting[] }) {
  const at = (m: Meeting) => Date.parse(m.startsAt);
  const others = meetings.filter((m) => m.id !== meeting.id).sort((a, b) => at(a) - at(b));
  const next = others.filter((m) => at(m) > at(meeting)).slice(0, 1);
  const past = others
    .filter((m) => at(m) < at(meeting))
    .slice(-5)
    .reverse();
  if (next.length + past.length === 0) return null;
  return (
    <section aria-labelledby="also-in-series" className="flex flex-col gap-1">
      <h2 id="also-in-series" className="text-md">
        Also in this series
      </h2>
      <ul>
        {[...next, ...past].map((m) => (
          <li key={m.id}>
            <Link
              to="/c/$meetingId"
              params={{ meetingId: String(m.id) }}
              className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm text-body hover:bg-paper-1"
            >
              <span className="font-mono text-2xs tracking-caps text-muted uppercase">
                {day(new Date(m.startsAt))}
              </span>
              {m.title}
              {next.includes(m) && <span className="text-muted">next</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Only a meeting added here can be deleted: the rest come back with the next sync. */
function DeleteMeeting({ meeting }: { meeting: Meeting }) {
  const [asking, setAsking] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { search } = useCalendar();
  const remove = useMutation({
    ...deleteMeetingMutation(),
    onSuccess: async () => {
      setAsking(false);
      await navigate({ to: '/c', search });
      await refresh(client, /meetings$/i);
    },
    onError: (error) => {
      toast(problem(error));
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setAsking(true);
        }}
      >
        Delete
      </Button>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Delete this meeting?"
        description="It was added here, so this only removes it from duet-lite, with its agenda, artifacts and conversations."
        footer={
          <>
            <Button
              onClick={() => {
                setAsking(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate({ path: { meetingId: meeting.id } });
              }}
            >
              Delete meeting
            </Button>
          </>
        }
      />
    </>
  );
}
