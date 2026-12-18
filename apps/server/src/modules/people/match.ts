// Who's who: a meeting's attendees and an action item's owner, matched to people. Attendees match by email, or by
// name when they have none. An owner is free text, so "Priya", "Priya Shah" and "priya@example.com" may be one
// person; a first name counts only when one of the meeting's people has it. The user is never a person.
import type { Attendee } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import type { Prisma } from '../../generated/prisma/client.ts';

type Db = Prisma.TransactionClient;
interface Named {
  id: number | null;
  name: string;
  email: string | null;
}

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const ME = new Set(['me', 'myself', 'i']);

/** An email as it's stored: lower case, or null for none. */
export const emailKey = (email: string | null | undefined): string | null =>
  email?.trim().toLowerCase() || null;

/** The id of the person `owner` names among `people`, or null for the user (`self`), nobody, or not sure. */
function ownerOf(
  owner: string | null | undefined,
  people: Named[],
  self: Attendee | undefined,
): number | null {
  const name = plain(owner ?? '');
  if (!name || ME.has(name)) return null;
  // The user is a candidate too, so "Sam" for the user isn't taken for another Sam.
  const me: Named[] = self
    ? [{ id: null, name: self.name ?? '', email: emailKey(self.email) }]
    : [];
  const candidates = [...people, ...me];
  const exact = candidates.find((p) => plain(p.name) === name || p.email === name);
  if (exact) return exact.id;
  const first = candidates.filter((p) => plain(p.name).split(' ')[0] === name);
  return first.length === 1 ? (first[0]?.id ?? null) : null;
}

/** What linking a meeting changed, for its events. */
export interface Linked {
  createdPeople: number[];
  actionItems: { id: number; taskId: number | null }[];
}

/**
 * Makes the meeting's people match its attendees, adding people it hasn't seen, then gives its action items that
 * have an owner but no person theirs. Call it in the transaction that saved the attendees.
 */
export async function linkMeetingPeople(
  db: Db,
  meetingId: number,
  attendees: Attendee[],
): Promise<Linked> {
  const everyone: Named[] = await db.person.findMany({
    select: { id: true, name: true, email: true },
  });
  const createdPeople: number[] = [];
  const ids = new Set<number>();
  for (const attendee of attendees) {
    if (attendee.isSelf) continue;
    const email = emailKey(attendee.email);
    const name = attendee.name?.trim() ?? '';
    if (!email && !name) continue;
    // By name only when there's no email, and only if it's one person: two Alex Kims stay apart.
    const byName = email ? [] : everyone.filter((p) => plain(p.name) === plain(name));
    let id = email
      ? (everyone.find((p) => p.email === email)?.id ?? null)
      : byName.length === 1
        ? (byName[0]?.id ?? null)
        : null;
    if (id === null) {
      const made = await db.person.create({ data: { name: name || (email ?? ''), email } });
      everyone.push(made);
      createdPeople.push(made.id);
      id = made.id;
    }
    ids.add(id);
  }
  await db.meetingPerson.deleteMany({ where: { meetingId, personId: { notIn: [...ids] } } });
  const had = await db.meetingPerson.findMany({ where: { meetingId }, select: { personId: true } });
  const missing = [...ids].filter((id) => !had.some(({ personId }) => personId === id));
  for (const personId of missing) await db.meetingPerson.create({ data: { meetingId, personId } });
  return { createdPeople, actionItems: await matchOwners(db, meetingId, attendees) };
}

async function meetingPeople(db: Db, meetingId: number): Promise<Named[]> {
  const rows = await db.meetingPerson.findMany({
    where: { meetingId },
    select: { person: { select: { id: true, name: true, email: true } } },
  });
  return rows.map(({ person }) => person);
}

/** Gives the meeting's action items that have an owner but no person the person the owner names, if any. */
async function matchOwners(db: Db, meetingId: number, attendees: Attendee[]) {
  const items = await db.actionItem.findMany({
    where: { agenda: { meetingId }, personId: null, owner: { not: null } },
    select: { id: true, owner: true, taskId: true },
  });
  if (items.length === 0) return [];
  const people = await meetingPeople(db, meetingId);
  const self = attendees.find((a) => a.isSelf);
  const matched: { id: number; taskId: number | null }[] = [];
  for (const item of items) {
    const personId = ownerOf(item.owner, people, self);
    if (personId === null) continue;
    await db.actionItem.update({ where: { id: item.id }, data: { personId } });
    matched.push({ id: item.id, taskId: item.taskId });
  }
  return matched;
}

/** The person an action item's owner is, among its meeting's people. */
export async function personForOwner(
  db: Db,
  meetingId: number,
  owner: string | null | undefined,
): Promise<number | null> {
  if (!owner?.trim()) return null;
  const meeting = await db.meeting.findUnique({
    where: { id: meetingId },
    select: { attendees: true },
  });
  const attendees = (meeting?.attendees ?? []) as unknown as Attendee[];
  return ownerOf(
    owner,
    await meetingPeople(db, meetingId),
    attendees.find((a) => a.isSelf),
  );
}

/**
 * Once, for the meetings saved before there were people: adds theirs. Each meeting in its own transaction, so a
 * long calendar doesn't hold the database; a stop halfway just does them again next time.
 */
export async function linkPeopleOnce(db: Database): Promise<void> {
  const settings = await db.settings.findUnique({ where: { id: 1 } });
  if (settings?.arePeopleLinked) return;
  const meetings = await db.meeting.findMany({ select: { id: true, attendees: true } });
  for (const { id, attendees } of meetings) {
    await db.$transaction((tx) => linkMeetingPeople(tx, id, attendees as unknown as Attendee[]));
  }
  await db.settings.upsert({
    where: { id: 1 },
    create: { id: 1, arePeopleLinked: true },
    update: { arePeopleLinked: true },
  });
}
