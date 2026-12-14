// What a calendar sync reads: the user's calendar events and meeting recordings, from wherever they are. Behind an
// interface, so tests use a fake and never reach a real calendar.
import type { Attendee } from '@duet-lite/contract/types';

/** One event on the calendar, as the reader found it. */
export interface CalendarEvent {
  /** The calendar's own id, to find the same meeting on the next sync. */
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  isAllDay: boolean;
  /** The calendar's id for the series, if it repeats. */
  seriesId: string | null;
  organizer: string | null;
  location: string | null;
  joinUrl: string | null;
  description: string | null;
  attendees: Attendee[];
  /** A project the event is clearly about, for the user to accept. */
  suggestedProjectId: number | null;
}

/** One meeting a recorder kept, such as a Zoom cloud recording. */
export interface CalendarRecording {
  source: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** The recorder's meeting number, such as Zoom's, if it has one: it's in the event's join link. */
  meetingNumber: string | null;
  hasTranscript: boolean | null;
  url: string | null;
  attendees: Attendee[];
}

/**
 * What one read found. `null` means that source couldn't be read at all, which isn't the same as finding nothing:
 * events missing from an unread calendar weren't cancelled.
 */
export interface CalendarReading {
  events: CalendarEvent[] | null;
  recordings: CalendarRecording[] | null;
  /** Anything the user should know, such as a recorder that wasn't connected. */
  notes: string | null;
}

export interface CalendarReader {
  /**
   * Only reads. Stops, by rejecting, when `signal` aborts. A reader that reads through a run says which, through
   * `started`, as soon as it's added.
   */
  read(
    range: { from: Date; to: Date },
    signal: AbortSignal,
    started?: (runId: number) => Promise<void>,
  ): Promise<CalendarReading>;
}

/**
 * For tests of what doesn't read the calendar. The server reads it through Claude (modules/runs/calendar-runs.ts).
 * A sync fails with this instead of finding nothing, which would look like an empty calendar.
 */
export const noCalendar: CalendarReader = {
  read: () =>
    Promise.reject(new Error('Reading the calendar needs Claude runs, which aren’t built yet.')),
};
