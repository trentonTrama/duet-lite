// The only place tags touch the database.
import type { TaggedResource } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import type { Prisma } from '../../generated/prisma/client.ts';

/** The database, or a transaction another module's delete is in. */
export type Client = Database | Prisma.TransactionClient;

/**
 * Which of `ids` exist, for each kind of thing a conversation can be tagged with. Those tables are other
 * workstreams', so they're only read, and only for whether a row is there.
 */
const EXISTING: Record<TaggedResource, (db: Database, ids: number[]) => Promise<{ id: number }[]>> =
  {
    project: (db, ids) => db.project.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    // A deleted task is only hidden, and can't be tagged.
    task: (db, ids) =>
      db.task.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true } }),
    meeting: (db, ids) => db.meeting.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    agenda: (db, ids) => db.agenda.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    'agenda-item': (db, ids) =>
      db.agendaItem.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    'action-item': (db, ids) =>
      db.actionItem.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    document: (db, ids) =>
      db.document.findMany({ where: { id: { in: ids } }, select: { id: true } }),
    person: (db, ids) => db.person.findMany({ where: { id: { in: ids } }, select: { id: true } }),
  };

export function tagsRepository(db: Database) {
  return {
    async existing(resource: TaggedResource, ids: number[]): Promise<Set<number>> {
      return new Set((await EXISTING[resource](db, ids)).map(({ id }) => id));
    },
  };
}

/** A conversation whose tags changed, with what it belongs to, for its event. */
export interface Retagged {
  id: number;
  taskId: number | null;
  meetingId: number | null;
}

/** Deletes the tags on these, and says which conversations had them. */
export async function deleteTags(
  client: Client,
  resource: TaggedResource,
  ids: number[],
): Promise<Retagged[]> {
  const where = { resource, resourceId: { in: ids } };
  const tagged = await client.conversation.findMany({
    where: { tags: { some: where } },
    orderBy: { id: 'asc' },
    select: { id: true, taskId: true, meetingId: true },
  });
  await client.conversationTag.deleteMany({ where });
  return tagged;
}
