// Meetings, their series and calendar syncs in the database. The only file in this module that uses Prisma.
import type { Prisma } from '../../generated/prisma/client.ts';
import type { Retagged } from '../conversations/tags.repository.ts';
import { deleteAllTagsOf } from '../conversations/tags.service.ts';

/** The database, or a transaction in it. */
export type Db = Prisma.TransactionClient;

const withSeries = { series: { select: { projectId: true } } } as const;
export type MeetingRow = Prisma.MeetingGetPayload<{ include: typeof withSeries }>;
export type MeetingSeriesRow = Prisma.MeetingSeriesGetPayload<object>;
export type CalendarSyncRow = Prisma.CalendarSyncGetPayload<object>;

export function findMeetings(db: Db, where: Prisma.MeetingWhereInput): Promise<MeetingRow[]> {
  return db.meeting.findMany({ where, include: withSeries, orderBy: { id: 'asc' } });
}

export function findMeeting(db: Db, id: number): Promise<MeetingRow | null> {
  return db.meeting.findUnique({ where: { id }, include: withSeries });
}

export function findMeetingByEvent(db: Db, calendarEventId: string) {
  return db.meeting.findUnique({ where: { calendarEventId } });
}

/** Starting in [from, to): the user's own time if they set one, else the calendar's. */
export function startingBetween(from?: Date, to?: Date): Prisma.MeetingWhereInput {
  if (!from && !to) return {};
  const range = { ...(from && { gte: from }), ...(to && { lt: to }) };
  return { OR: [{ startsAt: range }, { startsAt: null, syncedStartsAt: range }] };
}

export function createMeeting(db: Db, data: Prisma.MeetingUncheckedCreateInput) {
  return db.meeting.create({ data, include: withSeries });
}

export function updateMeeting(db: Db, id: number, data: Prisma.MeetingUncheckedUpdateInput) {
  return db.meeting.update({ where: { id }, data, include: withSeries });
}

/**
 * Its agenda, conversations, documents, runs and approvals go with it: the schema cascades. Tags can't, so the
 * ones on it and on all that are deleted here: call it in a transaction. Returns the other conversations whose tags
 * changed.
 */
export async function deleteMeeting(db: Db, id: number): Promise<Retagged[]> {
  const meeting = await db.meeting.findUniqueOrThrow({
    where: { id },
    select: {
      agenda: {
        select: {
          id: true,
          items: { select: { id: true } },
          actionItems: { select: { id: true } },
        },
      },
      conversations: { select: { id: true } },
    },
  });
  const conversationIds = meeting.conversations.map((conversation) => conversation.id);
  const documents = await db.document.findMany({
    where: { OR: [{ meetingId: id }, { conversationId: { in: conversationIds } }] },
    select: { id: true },
  });
  const { agenda } = meeting;
  const retagged = await deleteAllTagsOf(
    db,
    {
      meeting: [id],
      agenda: agenda ? [agenda.id] : [],
      'agenda-item': agenda?.items.map((item) => item.id) ?? [],
      'action-item': agenda?.actionItems.map((item) => item.id) ?? [],
      document: documents.map((document) => document.id),
    },
    conversationIds,
  );
  await db.meeting.delete({ where: { id } });
  return retagged;
}

/** Whether anything hangs off a meeting, so a sync must keep it even when it's gone from the calendar. */
export async function hasWork(db: Db, id: number): Promise<boolean> {
  const meeting = await db.meeting.findUnique({
    where: { id },
    select: {
      projectId: true,
      agenda: { select: { id: true } },
      _count: { select: { conversations: true, documents: true, runs: true, approvals: true } },
    },
  });
  if (!meeting) return false;
  const { conversations, documents, runs, approvals } = meeting._count;
  return (
    meeting.projectId !== null ||
    meeting.agenda !== null ||
    conversations + documents + runs + approvals > 0
  );
}

/** Of these meetings, those with a conversation holding a message newer than the user last read. */
export async function unreadMeetingIds(db: Db, ids: number[]): Promise<Set<number>> {
  const rows = await db.conversation.findMany({
    where: { meetingId: { in: ids }, lastMessageAt: { gt: db.conversation.fields.lastReadAt } },
    select: { meetingId: true },
  });
  return new Set(rows.flatMap(({ meetingId }) => (meetingId === null ? [] : [meetingId])));
}

/** The newest running run of each meeting. */
export async function activeRunIds(db: Db, ids: number[]): Promise<Map<number, number>> {
  const rows = await db.run.findMany({
    where: { meetingId: { in: ids }, status: 'running' },
    select: { id: true, meetingId: true },
    orderBy: { id: 'asc' },
  });
  return new Map(
    rows.flatMap(({ id, meetingId }) => (meetingId === null ? [] : [[meetingId, id]])),
  );
}

/** Everything in its conversations is read, its newest messages included even if they're stamped after `now`. */
export async function markRead(db: Db, meetingId: number, now: Date): Promise<void> {
  const unread = await db.conversation.findMany({
    where: { meetingId, lastMessageAt: { gt: db.conversation.fields.lastReadAt } },
    select: { id: true, lastMessageAt: true },
  });
  for (const { id, lastMessageAt } of unread) {
    const readAt = lastMessageAt > now ? lastMessageAt : now;
    await db.conversation.update({ where: { id }, data: { lastReadAt: readAt } });
  }
}

/** Its newest message is unread again, as the old app's "Mark unread" does. */
export async function markUnread(db: Db, meetingId: number): Promise<void> {
  const newest = await db.conversation.findFirst({
    where: { meetingId },
    orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
    select: { id: true, lastMessageAt: true },
  });
  if (!newest) return;
  await db.conversation.update({
    where: { id: newest.id },
    data: { lastReadAt: new Date(newest.lastMessageAt.getTime() - 1) },
  });
}

export async function projectExists(db: Db, id: number): Promise<boolean> {
  return (await db.project.count({ where: { id } })) > 0;
}

export function listSeries(db: Db): Promise<MeetingSeriesRow[]> {
  return db.meetingSeries.findMany({ orderBy: { id: 'asc' } });
}

export function findSeries(db: Db, id: number): Promise<MeetingSeriesRow | null> {
  return db.meetingSeries.findUnique({ where: { id } });
}

export function updateSeries(db: Db, id: number, data: { projectId: number | null }) {
  return db.meetingSeries.update({ where: { id }, data });
}

/** The series with this calendar id, made or retitled to match the calendar. Never touches the user's project. */
export async function syncSeries(
  db: Db,
  calendarSeriesId: string,
  title: string,
): Promise<{ series: MeetingSeriesRow; change: 'created' | 'updated' | null }> {
  const found = await db.meetingSeries.findUnique({ where: { calendarSeriesId } });
  if (!found) {
    return {
      series: await db.meetingSeries.create({ data: { calendarSeriesId, title } }),
      change: 'created',
    };
  }
  if (found.title === title) return { series: found, change: null };
  const series = await db.meetingSeries.update({ where: { id: found.id }, data: { title } });
  return { series, change: 'updated' };
}

export function listSyncs(db: Db): Promise<CalendarSyncRow[]> {
  return db.calendarSync.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
}

export function findSync(db: Db, id: number): Promise<CalendarSyncRow | null> {
  return db.calendarSync.findUnique({ where: { id } });
}

export function createSync(db: Db, data: { from: Date; to: Date; activity: string }) {
  return db.calendarSync.create({ data });
}

/** Which run reads a sync's calendar. */
export function setSyncRun(db: Db, id: number, runId: number): Promise<CalendarSyncRow> {
  return db.calendarSync.update({ where: { id }, data: { runId } });
}

export function runningSyncs(db: Db): Promise<CalendarSyncRow[]> {
  return db.calendarSync.findMany({ where: { status: 'running' } });
}

/** Ends a sync that is still running; null if it had already ended, such as by being stopped. */
export async function endSync(
  db: Db,
  id: number,
  data: { status: string; summary?: string | null; error?: string | null; finishedAt: Date },
): Promise<CalendarSyncRow | null> {
  const { count } = await db.calendarSync.updateMany({
    where: { id, status: 'running' },
    data: { ...data, activity: null },
  });
  return count === 0 ? null : findSync(db, id);
}
