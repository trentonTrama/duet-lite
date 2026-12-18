// Meetings and their series. A meeting from the calendar follows it: the user may only file it under a project and
// mark it read or unread, and a sync never changes those (sync.ts writes the `synced…` columns only).
import type {
  Attendee,
  Meeting,
  MeetingCreate,
  MeetingSeries,
  MeetingSource,
  MeetingUpdate,
  Recording,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { tagEvents } from '../conversations/tags.service.ts';
import * as repo from './meetings.repository.ts';

const HALF_HOUR_MS = 30 * 60 * 1000;
/** What a meeting from a calendar lets the user change. */
const FOLLOWS_CALENDAR_ALLOWS = new Set(['projectId', 'isUnread']);

const meetingChanged = (change: 'created' | 'updated' | 'deleted', id: number) =>
  changed({ change, resource: 'meeting', id, meetingId: id });

const iso = (date: Date) => date.toISOString();

function toMeeting(row: repo.MeetingRow, isUnread: boolean, activeRunId: number | null): Meeting {
  // The user's own value wins; a meeting from a calendar only has the calendar's.
  const startsAt = row.startsAt ?? row.syncedStartsAt ?? row.createdAt;
  return {
    id: row.id,
    seriesId: row.seriesId,
    title: row.title ?? row.syncedTitle ?? '',
    startsAt: iso(startsAt),
    endsAt: iso(row.endsAt ?? row.syncedEndsAt ?? new Date(startsAt.getTime() + HALF_HOUR_MS)),
    projectId: row.projectId ?? row.series?.projectId ?? null,
    description: row.description ?? row.syncedDescription,
    location: row.location ?? row.syncedLocation,
    joinUrl: row.joinUrl ?? row.syncedJoinUrl,
    suggestedProjectId: row.suggestedProjectId,
    isAllDay: row.isAllDay,
    isCancelled: row.isCancelled,
    source: row.source as MeetingSource,
    calendarEventId: row.calendarEventId,
    organizer: row.organizer,
    attendees: row.attendees as unknown as Attendee[],
    recording: row.recording as unknown as Recording | null,
    isUnread,
    activeRunId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** As the API shows them, earliest first. */
async function present(db: repo.Db, rows: repo.MeetingRow[]): Promise<Meeting[]> {
  const ids = rows.map((row) => row.id);
  const [unread, active] = await Promise.all([
    repo.unreadMeetingIds(db, ids),
    repo.activeRunIds(db, ids),
  ]);
  return rows
    .map((row) => toMeeting(row, unread.has(row.id), active.get(row.id) ?? null))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id);
}

async function presentOne(db: repo.Db, row: repo.MeetingRow): Promise<Meeting> {
  const [meeting] = await present(db, [row]);
  if (!meeting) throw new Error(`Meeting ${row.id} went missing.`);
  return meeting;
}

async function mustFind(db: repo.Db, id: number): Promise<repo.MeetingRow> {
  const row = await repo.findMeeting(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That meeting no longer exists.');
  return row;
}

async function checkProject(db: repo.Db, projectId: number | null | undefined): Promise<void> {
  if (projectId == null || (await repo.projectExists(db, projectId))) return;
  throw new ApiError(400, 'bad_request', `There’s no project ${projectId}.`, { projectId });
}

function checkTimes(startsAt: Date, endsAt: Date): void {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt < startsAt) {
    throw new ApiError(400, 'bad_request', 'A meeting can’t end before it starts.');
  }
}

export async function listMeetings(
  db: Database,
  query: { from?: string; to?: string } = {},
): Promise<Meeting[]> {
  const from = query.from === undefined ? undefined : new Date(query.from);
  const to = query.to === undefined ? undefined : new Date(query.to);
  return present(db, await repo.findMeetings(db, repo.startingBetween(from, to)));
}

export async function listSeriesMeetings(db: Database, seriesId: number): Promise<Meeting[]> {
  await mustFindSeries(db, seriesId);
  return present(db, await repo.findMeetings(db, { seriesId }));
}

/** Filed under the project itself, or through a series that is, when the meeting has no project of its own. */
export async function listProjectMeetings(db: Database, projectId: number): Promise<Meeting[]> {
  if (!(await repo.projectExists(db, projectId))) {
    throw new ApiError(404, 'not_found', 'That project no longer exists.');
  }
  const where = { OR: [{ projectId }, { projectId: null, series: { projectId } }] };
  return present(db, await repo.findMeetings(db, where));
}

/** The meetings a person was invited to, latest first. Whether the person exists is the caller's to check. */
export async function listPersonMeetings(db: Database, personId: number): Promise<Meeting[]> {
  return (
    await present(db, await repo.findMeetings(db, { people: { some: { personId } } }))
  ).reverse();
}

export async function getMeeting(db: Database, id: number): Promise<Meeting> {
  return presentOne(db, await mustFind(db, id));
}

export async function createMeeting(
  db: Database,
  events: Events,
  input: MeetingCreate,
): Promise<Meeting> {
  const startsAt = new Date(input.startsAt);
  const endsAt = input.endsAt
    ? new Date(input.endsAt)
    : new Date(startsAt.getTime() + HALF_HOUR_MS);
  checkTimes(startsAt, endsAt);
  await checkProject(db, input.projectId);
  const row = await events.afterSave(
    () =>
      repo.createMeeting(db, {
        source: 'manual',
        title: input.title,
        startsAt,
        endsAt,
        projectId: input.projectId ?? null,
        description: input.description ?? null,
        location: input.location ?? null,
        joinUrl: input.joinUrl ?? null,
      }),
    (saved) => [meetingChanged('created', saved.id)],
  );
  return presentOne(db, row);
}

export async function updateMeeting(
  db: Database,
  events: Events,
  id: number,
  change: MeetingUpdate,
  now = new Date(),
): Promise<Meeting> {
  const row = await mustFind(db, id);
  const sent = Object.keys(change).filter(
    (key) => change[key as keyof MeetingUpdate] !== undefined,
  );
  const refused = sent.filter((key) => !FOLLOWS_CALENDAR_ALLOWS.has(key));
  if (row.source !== 'manual' && refused.length > 0) {
    throw new ApiError(
      409,
      'conflict',
      'This meeting follows the calendar, so only its project and whether it’s read can change.',
      { fields: refused },
    );
  }
  const { isUnread, startsAt, endsAt, ...rest } = change;
  if (startsAt !== undefined || endsAt !== undefined) {
    checkTimes(new Date(startsAt ?? row.startsAt ?? 0), new Date(endsAt ?? row.endsAt ?? 0));
  }
  await checkProject(db, rest.projectId);
  const saved = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        if (isUnread === false) await repo.markRead(tx, id, now);
        if (isUnread === true) await repo.markUnread(tx, id);
        return repo.updateMeeting(tx, id, {
          ...rest,
          ...(startsAt !== undefined && { startsAt: new Date(startsAt) }),
          ...(endsAt !== undefined && { endsAt: new Date(endsAt) }),
        });
      }),
    () => [meetingChanged('updated', id)],
  );
  return presentOne(db, saved);
}

/** Only one added by hand: the rest come back on the next sync. */
export async function deleteMeeting(
  db: Database,
  events: Events,
  id: number,
  deleting: (meetingId: number) => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  const row = await mustFind(db, id);
  if (row.source !== 'manual') {
    throw new ApiError(409, 'conflict', 'Only a meeting added by hand can be deleted.');
  }
  await deleting(id);
  await events.afterSave(
    () => db.$transaction((tx) => repo.deleteMeeting(tx, id)),
    (retagged) => [meetingChanged('deleted', id), ...tagEvents(retagged)],
  );
}

function toSeries(row: repo.MeetingSeriesRow): MeetingSeries {
  return {
    id: row.id,
    title: row.title,
    projectId: row.projectId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

async function mustFindSeries(db: Database, id: number): Promise<repo.MeetingSeriesRow> {
  const row = await repo.findSeries(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That meeting series no longer exists.');
  return row;
}

export async function listMeetingSeries(db: Database): Promise<MeetingSeries[]> {
  return (await repo.listSeries(db)).map(toSeries);
}

export async function getMeetingSeries(db: Database, id: number): Promise<MeetingSeries> {
  return toSeries(await mustFindSeries(db, id));
}

/** Files every meeting in it that has no project of its own, those still to come included. */
export async function updateMeetingSeries(
  db: Database,
  events: Events,
  id: number,
  change: { projectId: number | null },
): Promise<MeetingSeries> {
  await mustFindSeries(db, id);
  await checkProject(db, change.projectId);
  // Their projectId comes from the series, so the app reads them again too.
  const following = await repo.findMeetings(db, { seriesId: id, projectId: null });
  const saved = await events.afterSave(
    () => repo.updateSeries(db, id, { projectId: change.projectId }),
    () => [
      changed({ change: 'updated', resource: 'meeting-series', id }),
      ...following.map((meeting) => meetingChanged('updated', meeting.id)),
    ],
  );
  return toSeries(saved);
}
