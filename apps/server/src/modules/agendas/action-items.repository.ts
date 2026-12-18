// Action items in the database.
import type { Prisma } from '../../generated/prisma/client.ts';
import type { Db } from './agendas.repository.ts';

/** With its task's `deletedAt`: a deleted task is hidden, and a link to one reads as no task. */
const withTask = { task: { select: { deletedAt: true } } } as const;
export type ActionItemRow = Prisma.ActionItemGetPayload<{ include: typeof withTask }>;

export function findActionItems(db: Db, where: Prisma.ActionItemWhereInput) {
  return db.actionItem.findMany({ where, include: withTask, orderBy: { id: 'asc' } });
}

export function findActionItem(db: Db, id: number) {
  return db.actionItem.findUnique({
    where: { id },
    include: { ...withTask, agenda: { select: { meetingId: true } } },
  });
}

export function createActionItem(db: Db, data: Prisma.ActionItemUncheckedCreateInput) {
  return db.actionItem.create({ data, include: withTask });
}

export function updateActionItem(db: Db, id: number, data: Prisma.ActionItemUncheckedUpdateInput) {
  return db.actionItem.update({ where: { id }, data, include: withTask });
}

export async function deleteActionItem(db: Db, id: number): Promise<void> {
  await db.actionItem.delete({ where: { id } });
}

/** A task that's there and not deleted. */
export async function taskExists(db: Db, id: number): Promise<boolean> {
  return (await db.task.count({ where: { id, deletedAt: null } })) > 0;
}

export async function personExists(db: Db, id: number): Promise<boolean> {
  return (await db.person.count({ where: { id } })) > 0;
}

export function agendaOfItem(db: Db, agendaItemId: number) {
  return db.agendaItem.findUnique({ where: { id: agendaItemId }, select: { agendaId: true } });
}
