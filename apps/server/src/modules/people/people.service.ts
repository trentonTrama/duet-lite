// People: who the user meets with. A calendar sync adds them from meetings' attendees (match.ts), and the user can
// add, change and delete them. Their meetings, action items and the conversations about them are listed by the
// modules that own those, after `mustFindPerson`.
import type { Person, PersonCreate, PersonUpdate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { deleteTagsOf, tagEvents } from '../conversations/tags.service.ts';
import { emailKey } from './match.ts';
import * as repo from './people.repository.ts';

const personChanged = (change: 'created' | 'updated' | 'deleted', id: number) =>
  changed({ change, resource: 'person', id });

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

function toPerson(row: repo.PersonRow, counts: repo.Counts | undefined): Person {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    notes: row.notes,
    meetingCount: counts?.meetingCount ?? 0,
    openActionItemCount: counts?.openActionItemCount ?? 0,
    lastMetAt: counts?.lastMetAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** As the API shows them, by name. */
async function present(db: repo.Db, rows: repo.PersonRow[]): Promise<Person[]> {
  const counts = await repo.countsOf(
    db,
    rows.map(({ id }) => id),
    new Date(),
  );
  return rows
    .map((row) => toPerson(row, counts.get(row.id)))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

async function presentOne(db: repo.Db, row: repo.PersonRow): Promise<Person> {
  const [person] = await present(db, [row]);
  if (!person) throw new Error(`Person ${row.id} went missing.`);
  return person;
}

export async function mustFindPerson(db: repo.Db, id: number): Promise<repo.PersonRow> {
  const row = await repo.findPerson(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That person no longer exists.');
  return row;
}

function cleanName(name: string): string {
  const clean = name.trim();
  if (!clean) throw new ApiError(400, 'bad_request', 'Give them a name.');
  return clean;
}

/** One person per email: 409 if another already has it. */
async function checkEmail(db: repo.Db, email: string | null, self?: number): Promise<void> {
  if (email === null) return;
  const other = await repo.findByEmail(db, email);
  if (other && other.id !== self) {
    throw new ApiError(409, 'conflict', `${other.name || 'Someone'} already has ${email}.`, {
      personId: other.id,
    });
  }
}

export async function listPeople(db: Database, search = ''): Promise<Person[]> {
  const words = plain(search).split(' ').filter(Boolean);
  // In memory, not SQL: people are few, and matching ignores case the same on any database.
  const rows = (await repo.findPeople(db)).filter((row) => {
    const haystack = plain(`${row.name} ${row.email ?? ''}`);
    return words.every((word) => haystack.includes(word));
  });
  return present(db, rows);
}

export async function listMeetingPeople(db: Database, meetingId: number): Promise<Person[]> {
  if (!(await repo.meetingExists(db, meetingId))) {
    throw new ApiError(404, 'not_found', 'That meeting no longer exists.');
  }
  const ids = await repo.meetingPersonIds(db, meetingId);
  return present(db, await repo.findPeople(db, { id: { in: ids } }));
}

export async function getPerson(db: Database, id: number): Promise<Person> {
  return presentOne(db, await mustFindPerson(db, id));
}

export async function createPerson(
  db: Database,
  events: Events,
  input: PersonCreate,
): Promise<Person> {
  const name = cleanName(input.name);
  const email = emailKey(input.email);
  const row = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        await checkEmail(tx, email);
        return repo.createPerson(tx, { name, email, notes: input.notes ?? '' });
      }),
    (saved) => [personChanged('created', saved.id)],
  );
  return presentOne(db, row);
}

export async function updatePerson(
  db: Database,
  events: Events,
  id: number,
  change: PersonUpdate,
): Promise<Person> {
  await mustFindPerson(db, id);
  const name = change.name === undefined ? undefined : cleanName(change.name);
  const email = change.email === undefined ? undefined : emailKey(change.email);
  const row = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        if (email !== undefined) await checkEmail(tx, email, id);
        return repo.updatePerson(tx, id, { name, email, notes: change.notes });
      }),
    (saved) => [personChanged('updated', saved.id)],
  );
  return presentOne(db, row);
}

/** Their action items keep the owner's name and lose the person; conversations lose the tag. */
export async function deletePerson(db: Database, events: Events, id: number): Promise<void> {
  await mustFindPerson(db, id);
  await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        const items = await tx.actionItem.findMany({
          where: { personId: id },
          select: { id: true, taskId: true, agenda: { select: { meetingId: true } } },
        });
        const retagged = await deleteTagsOf(tx, 'person', [id]);
        await repo.deletePerson(tx, id);
        return { items, retagged };
      }),
    ({ items, retagged }) => [
      personChanged('deleted', id),
      ...items.map((item) =>
        changed({
          change: 'updated',
          resource: 'action-item',
          id: item.id,
          meetingId: item.agenda.meetingId,
          ...(item.taskId !== null && { taskId: item.taskId }),
        }),
      ),
      ...tagEvents(retagged),
    ],
  );
}
