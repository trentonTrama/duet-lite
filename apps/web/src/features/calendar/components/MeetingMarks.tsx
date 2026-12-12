import type { Meeting, Project } from '@duet-lite/contract/types';
import { Mic, Repeat, Users } from 'lucide-react';

/**
 * What today's calendar marks a meeting with: its project, its series, a recording, people and a
 * run at work. Lucide icons where today's has emoji, each named for a screen reader.
 */
export function MeetingMarks({
  meeting,
  project,
  people = false,
}: {
  meeting: Meeting;
  project?: Project | undefined;
  /** How many were invited, as the list shows it. */
  people?: boolean;
}) {
  const icon = 'size-3.5 shrink-0';
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-3xs tracking-caps text-muted uppercase">
      {project && <span>{project.key}</span>}
      {meeting.seriesId !== null && <Repeat aria-label="Recurring series" className={icon} />}
      {meeting.recording && (
        <Mic
          aria-label={`Recording found${meeting.recording.hasTranscript ? ', with transcript' : ''}`}
          className={icon}
        />
      )}
      {people && meeting.attendees.length > 0 && (
        <span className="inline-flex items-center gap-0.5">
          {meeting.attendees.length}
          <Users aria-label="invited" className={icon} />
        </span>
      )}
      {meeting.activeRunId !== null && (
        <span className="inline-flex items-center gap-1 text-info-600">
          <span aria-hidden className="size-1.5 rounded-full bg-info-600" />
          Working
        </span>
      )}
    </span>
  );
}
