// The only place people touch the database, except the matching in match.ts.
import type { Database } from '../../db/database.ts';
import type { Prisma } from '../../generated/prisma/client.ts';

export type Db = Database | Prisma.TransactionClient;
export type PersonRow = Prisma.PersonGetPayload<object>;

/** What's worked out for each person, not stored. */
export interface Counts {
  meetingCount: number;
  openActionItemCount: number;
  lastMetAt: Date | null;
}

export function findPeople(db: Db, where: Prisma.PersonWhereInput = {}): Promise<PersonRow[]> {
  return db.person.findMany({ where, orderBy: { id: 'asc' } });
}

export function findPerson(db: Db, id: number): Promise<PersonRow | null> {
  return db.person.findUnique({ where: { id } });
}

export function findByEmail(db: Db, email: string): Promise<PersonRow | null> {
  return db.person.findUnique({ where: { email } });
}

export function createPerson(db: Db, data: Prisma.PersonCreateInput): Promise<PersonRow> {
  return db.person.create({ data });
}

export function updatePerson(
  db: Db,
  id: number,
  data: Prisma.PersonUpdateInput,
): Promise<PersonRow> {
  return db.person.update({ where: { id }, data });
}

export async function deletePerson(db: Db, id: number): Promise<void> {
  await db.person.delete({ where: { id } });
}

/** The ids of the meeting's people. */
export async function meetingPersonIds(db: Db, meetingId: number): Promise<number[]> {
  const rows = await db.meetingPerson.findMany({
    where: { meetingId },
    select: { personId: true },
  });
  return rows.map(({ personId }) => personId);
}

export async function meetingExists(db: Db, id: number): Promise<boolean> {
  return (await db.meeting.count({ where: { id } })) > 0;
}

/** The meetings and open action items of each of `ids`, and when the latest meeting that has started began. */
export async function countsOf(db: Db, ids: number[], now: Date): Promise<Map<number, Counts>> {
  const [links, open] = await Promise.all([
    db.meetingPerson.findMany({
      where: { personId: { in: ids } },
      select: {
        personId: true,
        meeting: { select: { startsAt: true, syncedStartsAt: true, isCancelled: true } },
      },
    }),
    db.actionItem.groupBy({
      by: ['personId'],
      where: { personId: { in: ids }, status: 'open' },
      _count: { _all: true },
    }),
  ]);
  const counts = new Map<number, Counts>(
    ids.map((id) => [id, { meetingCount: 0, openActionItemCount: 0, lastMetAt: null }]),
  );
  for (const { personId, meeting } of links) {
    const count = counts.get(personId);
    if (!count) continue;
    count.meetingCount++;
    // The user's own time wins, as on the meeting itself. A cancelled one never happened.
    const start = meeting.startsAt ?? meeting.syncedStartsAt;
    if (!start || meeting.isCancelled || start > now) continue;
    if (!count.lastMetAt || start > count.lastMetAt) count.lastMetAt = start;
  }
  for (const { personId, _count } of open) {
    const count = personId === null ? undefined : counts.get(personId);
    if (count) count.openActionItemCount = _count._all;
  }
  return counts;
}
