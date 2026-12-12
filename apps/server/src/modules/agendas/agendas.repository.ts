// Agendas and agenda items in the database. The only file in this module that uses Prisma.
import type { Prisma } from '../../generated/prisma/client.ts';

/** The database, or a transaction in it. */
export type Db = Prisma.TransactionClient;
export type AgendaRow = Prisma.AgendaGetPayload<object>;
export type AgendaItemRow = Prisma.AgendaItemGetPayload<object>;

export async function meetingExists(db: Db, id: number): Promise<boolean> {
  return (await db.meeting.count({ where: { id } })) > 0;
}

/** The meeting a run works on, or null for one that works on none, or isn't there. */
export async function meetingOfRun(db: Db, runId: number): Promise<number | null> {
  const run = await db.run.findUnique({ where: { id: runId }, select: { meetingId: true } });
  return run?.meetingId ?? null;
}

export function agendasOfMeeting(db: Db, meetingId: number): Promise<AgendaRow[]> {
  return db.agenda.findMany({ where: { meetingId } });
}

export function findAgenda(db: Db, id: number): Promise<AgendaRow | null> {
  return db.agenda.findUnique({ where: { id } });
}

export function createAgenda(db: Db, data: { meetingId: number; goal: string | null }) {
  return db.agenda.create({ data });
}

export function updateAgenda(db: Db, id: number, data: { goal?: string | null }) {
  return db.agenda.update({ where: { id }, data });
}

/** Its items go with it: the schema cascades. */
export async function deleteAgenda(db: Db, id: number): Promise<void> {
  await db.agenda.delete({ where: { id } });
}

export function countActionItems(db: Db, agendaId: number): Promise<number> {
  return db.actionItem.count({ where: { agendaId } });
}

export function itemsOf(db: Db, agendaId: number): Promise<AgendaItemRow[]> {
  return db.agendaItem.findMany({
    where: { agendaId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  });
}

export function countItems(db: Db, agendaId: number): Promise<number> {
  return db.agendaItem.count({ where: { agendaId } });
}

export function findItem(db: Db, id: number) {
  return db.agendaItem.findUnique({
    where: { id },
    include: { agenda: { select: { meetingId: true } } },
  });
}

export function createItem(db: Db, data: Prisma.AgendaItemUncheckedCreateInput) {
  return db.agendaItem.create({ data });
}

export function updateItem(db: Db, id: number, data: Prisma.AgendaItemUncheckedUpdateInput) {
  return db.agendaItem.update({ where: { id }, data });
}

export async function deleteItem(db: Db, id: number): Promise<void> {
  await db.agendaItem.delete({ where: { id } });
}

/** Moves the items at positions [from, to] of an agenda by `by`, to open or close a gap. */
export async function shiftItems(
  db: Db,
  agendaId: number,
  range: { from: number; to?: number },
  by: 1 | -1,
): Promise<void> {
  await db.agendaItem.updateMany({
    where: {
      agendaId,
      position: { gte: range.from, ...(range.to !== undefined && { lte: range.to }) },
    },
    data: { position: { increment: by } },
  });
}
