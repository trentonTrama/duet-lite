// Applying what a calendar read found. It writes only what the calendar knows: the `synced…` columns, attendees, the
// recording and the like. The user's own columns (title, times, project…) are never written, so a sync can't undo
// anything the user chose.
import type { Recording } from '@duet-lite/contract/types';
import type { Prisma } from '../../generated/prisma/client.ts';
import { changed, type Change } from '../../http/events.ts';
import { type Linked, linkMeetingPeople } from '../people/match.ts';
import type { CalendarEvent, CalendarReading, CalendarRecording } from './calendar.ts';
import * as repo from './meetings.repository.ts';

/** How far apart a recording and its calendar event may start and still be the same meeting. */
const SAME_MEETING_MS = 15 * 60 * 1000;

export interface SyncResult {
  changes: ReturnType<typeof changed>[];
  summary: string;
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

class Tally {
  added = 0;
  updated = 0;
  removed = 0;
  recordings = 0;
  readonly changes: Change[] = [];
  private readonly seen = new Set<string>();

  /** `owners` is what the changed thing belongs to; a meeting belongs to itself. */
  note(
    change: Change['change'],
    resource: Change['resource'],
    id: number,
    owners: Omit<Change, 'change' | 'resource' | 'id'> = {},
  ): void {
    const key = `${resource}:${String(id)}`;
    if (this.seen.has(key) && change === 'updated') return;
    this.seen.add(key);
    this.changes.push({
      change,
      resource,
      id,
      ...owners,
      ...(resource === 'meeting' && { meetingId: id }),
    });
  }

  /** The people a meeting's attendees added, and the action items that found their owner among them. */
  linked(meetingId: number, { createdPeople, actionItems }: Linked): void {
    for (const id of createdPeople) this.note('created', 'person', id);
    for (const item of actionItems) {
      this.note('updated', 'action-item', item.id, {
        meetingId,
        ...(item.taskId !== null && { taskId: item.taskId }),
      });
    }
  }

  summary(): string {
    const recordings = `${this.recordings} recording${this.recordings === 1 ? '' : 's'}`;
    return `${this.added} new, ${this.updated} updated, ${this.removed} removed, ${recordings}`;
  }
}

/** The calendar's side of a meeting: everything a sync may write. */
function calendarSide(event: CalendarEvent, seriesId: number | null) {
  return {
    seriesId,
    syncedTitle: event.title,
    syncedStartsAt: event.startsAt,
    syncedEndsAt: event.endsAt,
    syncedDescription: event.description,
    syncedLocation: event.location,
    syncedJoinUrl: event.joinUrl,
    isAllDay: event.isAllDay,
    isCancelled: false,
    organizer: event.organizer,
    attendees: json(event.attendees),
  };
}

/** Whether saving `next` would change anything in `row`. */
function differs(row: Record<string, unknown>, next: Record<string, unknown>): boolean {
  const same = (a: unknown, b: unknown) =>
    a instanceof Date && b instanceof Date
      ? a.getTime() === b.getTime()
      : JSON.stringify(a) === JSON.stringify(b);
  return Object.entries(next).some(([key, value]) => !same(row[key], value));
}

async function syncEvent(db: repo.Db, event: CalendarEvent, tally: Tally): Promise<void> {
  let seriesId: number | null = null;
  if (event.seriesId !== null) {
    const { series, change } = await repo.syncSeries(db, event.seriesId, event.title);
    seriesId = series.id;
    if (change) tally.note(change, 'meeting-series', series.id);
  }
  // A guess for the user to accept; a project that's gone is no guess.
  const guess = event.suggestedProjectId;
  const suggested = guess !== null && (await repo.projectExists(db, guess)) ? guess : null;
  const side = calendarSide(event, seriesId);
  const found = await repo.findMeetingByEvent(db, event.id);
  if (!found) {
    const made = await repo.createMeeting(db, {
      source: 'calendar',
      calendarEventId: event.id,
      suggestedProjectId: suggested,
      ...side,
    });
    tally.added++;
    tally.note('created', 'meeting', made.id);
    tally.linked(made.id, await linkMeetingPeople(db, made.id, event.attendees));
    return;
  }
  // A guess the calendar stops making is kept: the user may not have seen it yet.
  const next = { ...side, ...(suggested !== null && { suggestedProjectId: suggested }) };
  if (!differs(found, next)) return;
  await repo.updateMeeting(db, found.id, next);
  tally.updated++;
  tally.note('updated', 'meeting', found.id);
  tally.linked(found.id, await linkMeetingPeople(db, found.id, event.attendees));
}

/**
 * Meetings in the range that the calendar no longer has were cancelled, or the user declined them. One with nothing
 * attached goes; one with work attached, or that the user filed under a project, is kept and marked cancelled.
 */
async function dropGone(
  db: repo.Db,
  range: { from: Date; to: Date },
  seen: Set<string>,
  tally: Tally,
): Promise<void> {
  const gone = await repo.findMeetings(db, {
    source: 'calendar',
    isCancelled: false,
    calendarEventId: { notIn: [...seen] },
    syncedStartsAt: { gte: range.from, lt: range.to },
  });
  for (const meeting of gone) {
    if (await repo.hasWork(db, meeting.id)) {
      await repo.updateMeeting(db, meeting.id, { isCancelled: true });
      tally.updated++;
      tally.note('updated', 'meeting', meeting.id);
    } else {
      const retagged = await repo.deleteMeeting(db, meeting.id);
      tally.removed++;
      tally.note('deleted', 'meeting', meeting.id);
      for (const conversation of retagged) {
        tally.note('updated', 'conversation', conversation.id, {
          taskId: conversation.taskId,
          meetingId: conversation.meetingId,
          conversationId: conversation.id,
        });
      }
    }
  }
}

/** The calendar meeting a recording is of: its join link has the recorder's meeting number, or it has the title. */
async function eventOf(db: repo.Db, recording: CalendarRecording) {
  const start = recording.startsAt.getTime();
  const near = await repo.findMeetings(db, {
    source: 'calendar',
    syncedStartsAt: {
      gte: new Date(start - SAME_MEETING_MS),
      lte: new Date(start + SAME_MEETING_MS),
    },
  });
  const { meetingNumber } = recording;
  const title = recording.title.trim().toLowerCase();
  return (
    near.find((m) => meetingNumber !== null && m.syncedJoinUrl?.includes(meetingNumber)) ??
    near.find((m) => (m.syncedTitle ?? '').trim().toLowerCase() === title) ??
    (near.length === 1 ? near[0] : undefined)
  );
}

/** A recording with no calendar event is a meeting of its own, found again by its link or its start. */
async function syncRecording(db: repo.Db, recording: CalendarRecording, tally: Tally) {
  tally.recordings++;
  const saved: Recording = {
    source: recording.source,
    hasTranscript: recording.hasTranscript,
    url: recording.url,
  };
  const event = await eventOf(db, recording);
  if (event) {
    if (!differs(event, { recording: saved })) return;
    await repo.updateMeeting(db, event.id, { recording: json(saved) });
    tally.note('updated', 'meeting', event.id);
    return;
  }
  const own = await repo.findMeetings(db, {
    source: 'recording',
    syncedStartsAt: recording.startsAt,
  });
  const same = own.find((m) => (m.recording as Recording | null)?.url === recording.url);
  const side = {
    syncedTitle: recording.title,
    syncedStartsAt: recording.startsAt,
    syncedEndsAt: recording.endsAt,
    attendees: json(recording.attendees),
    recording: json(saved),
  };
  if (same) {
    if (!differs(same, side)) return;
    await repo.updateMeeting(db, same.id, side);
    tally.note('updated', 'meeting', same.id);
    tally.linked(same.id, await linkMeetingPeople(db, same.id, recording.attendees));
    return;
  }
  const made = await repo.createMeeting(db, { source: 'recording', ...side });
  tally.added++;
  tally.note('created', 'meeting', made.id);
  tally.linked(made.id, await linkMeetingPeople(db, made.id, recording.attendees));
}

/** Saves a reading. Run it in one transaction, so a sync that fails halfway leaves nothing behind. */
export async function applyReading(
  db: repo.Db,
  reading: CalendarReading,
  range: { from: Date; to: Date },
): Promise<SyncResult> {
  const tally = new Tally();
  if (reading.events) {
    for (const event of reading.events) await syncEvent(db, event, tally);
    await dropGone(db, range, new Set(reading.events.map((event) => event.id)), tally);
  }
  for (const recording of reading.recordings ?? []) await syncRecording(db, recording, tally);

  const unread = [
    reading.events === null && 'calendar',
    reading.recordings === null && 'recordings',
  ];
  const missing = unread.filter(Boolean).join(' or ');
  const parts = [tally.summary(), missing && `couldn’t read the ${missing}`, reading.notes];
  return {
    changes: tally.changes.map((change) => changed(change)),
    summary: parts.filter(Boolean).join(' · '),
  };
}
