// A meeting's agenda and its items. A meeting has at most one agenda; its items are numbered 1, 2, 3… with no gaps.
import type { FastifyRequest } from 'fastify';
import type {
  Agenda,
  AgendaCreate,
  AgendaItem,
  AgendaItemCreate,
  AgendaItemUpdate,
  AgendaUpdate,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { deleteAllTagsOf, deleteTagsOf, tagEvents } from '../conversations/tags.service.ts';
import * as repo from './agendas.repository.ts';

export type Caller = FastifyRequest['caller'];

const agendaChanged = (change: 'created' | 'updated' | 'deleted', id: number, meetingId: number) =>
  changed({ change, resource: 'agenda', id, meetingId });
const itemChanged = (change: 'created' | 'updated' | 'deleted', id: number, meetingId: number) =>
  changed({ change, resource: 'agenda-item', id, meetingId });

const iso = (date: Date) => date.toISOString();

function toAgenda(row: repo.AgendaRow): Agenda {
  const { id, meetingId, goal, createdAt, updatedAt } = row;
  return { id, meetingId, goal, createdAt: iso(createdAt), updatedAt: iso(updatedAt) };
}

function toItem(row: repo.AgendaItemRow): AgendaItem {
  const { id, agendaId, title, notes, minutes, position, isDone, createdAt, updatedAt } = row;
  return {
    id,
    agendaId,
    title,
    notes,
    minutes,
    position,
    isDone,
    createdAt: iso(createdAt),
    updatedAt: iso(updatedAt),
  };
}

/**
 * A run may only change the meeting it works on, and what belongs to it. The app may change any. The guard has
 * already refused anyone else.
 */
export async function checkCaller(db: repo.Db, caller: Caller, meetingId: number): Promise<void> {
  if (caller.kind !== 'run') return;
  if ((await repo.meetingOfRun(db, caller.runId)) === meetingId) return;
  throw new ApiError(403, 'forbidden', 'A run may only change the meeting it’s working on.');
}

async function mustFindAgenda(db: repo.Db, id: number): Promise<repo.AgendaRow> {
  const row = await repo.findAgenda(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That agenda no longer exists.');
  return row;
}

async function mustFindItem(db: repo.Db, id: number) {
  const row = await repo.findItem(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That agenda item no longer exists.');
  return row;
}

/** Within 1…last, where last is the end of the list. */
const clamp = (position: number, last: number) => Math.min(Math.max(position, 1), last);

export async function listMeetingAgendas(db: Database, meetingId: number): Promise<Agenda[]> {
  if (!(await repo.meetingExists(db, meetingId))) {
    throw new ApiError(404, 'not_found', 'That meeting no longer exists.');
  }
  return (await repo.agendasOfMeeting(db, meetingId)).map(toAgenda);
}

export async function createAgenda(
  db: Database,
  events: Events,
  caller: Caller,
  meetingId: number,
  input: AgendaCreate,
): Promise<Agenda> {
  if (!(await repo.meetingExists(db, meetingId))) {
    throw new ApiError(404, 'not_found', 'That meeting no longer exists.');
  }
  await checkCaller(db, caller, meetingId);
  const hasOne = () => new ApiError(409, 'conflict', 'That meeting already has an agenda.');
  if ((await repo.agendasOfMeeting(db, meetingId)).length > 0) throw hasOne();
  try {
    const row = await events.afterSave(
      () => repo.createAgenda(db, { meetingId, goal: input.goal ?? null }),
      (saved) => [agendaChanged('created', saved.id, meetingId)],
    );
    return toAgenda(row);
  } catch (error) {
    // Two at once: `meetingId` is unique, so the second fails here.
    if ((error as { code?: string }).code === 'P2002') throw hasOne();
    throw error;
  }
}

export async function getAgenda(db: Database, id: number): Promise<Agenda> {
  return toAgenda(await mustFindAgenda(db, id));
}

export async function updateAgenda(
  db: Database,
  events: Events,
  id: number,
  change: AgendaUpdate,
): Promise<Agenda> {
  const { meetingId } = await mustFindAgenda(db, id);
  const row = await events.afterSave(
    () => repo.updateAgenda(db, id, { goal: change.goal }),
    () => [agendaChanged('updated', id, meetingId)],
  );
  return toAgenda(row);
}

/** With its items. Refused while it has action items, which would otherwise go with it. */
export async function deleteAgenda(db: Database, events: Events, id: number): Promise<void> {
  const { meetingId } = await mustFindAgenda(db, id);
  await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        if ((await repo.countActionItems(tx, id)) > 0) {
          throw new ApiError(
            409,
            'conflict',
            'That agenda has action items: delete or move those first.',
          );
        }
        // Its items go with it (the schema cascades), and so do the tags on them.
        const items = await repo.itemsOf(tx, id);
        const retagged = await deleteAllTagsOf(tx, {
          agenda: [id],
          'agenda-item': items.map((item) => item.id),
        });
        await repo.deleteAgenda(tx, id);
        return retagged;
      }),
    (retagged) => [agendaChanged('deleted', id, meetingId), ...tagEvents(retagged)],
  );
}

export async function listItems(db: Database, agendaId: number): Promise<AgendaItem[]> {
  await mustFindAgenda(db, agendaId);
  return (await repo.itemsOf(db, agendaId)).map(toItem);
}

export async function createItem(
  db: Database,
  events: Events,
  caller: Caller,
  agendaId: number,
  input: AgendaItemCreate,
): Promise<AgendaItem> {
  const { meetingId } = await mustFindAgenda(db, agendaId);
  await checkCaller(db, caller, meetingId);
  const row = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        await repo.lockAgenda(tx, agendaId);
        const end = (await repo.countItems(tx, agendaId)) + 1;
        const position = clamp(input.position ?? end, end);
        // Makes room: everything from its place on moves down one.
        const shifted = await repo.shiftItems(tx, agendaId, { from: position }, 1);
        const item = await repo.createItem(tx, {
          agendaId,
          title: input.title,
          notes: input.notes ?? '',
          minutes: input.minutes ?? null,
          isDone: input.isDone ?? false,
          position,
        });
        return { item, shifted };
      }),
    ({ item, shifted }) => [
      itemChanged('created', item.id, meetingId),
      ...shifted.map((other) => itemChanged('updated', other, meetingId)),
    ],
  );
  return toItem(row.item);
}

export async function getItem(db: Database, id: number): Promise<AgendaItem> {
  return toItem(await mustFindItem(db, id));
}

export async function updateItem(
  db: Database,
  events: Events,
  caller: Caller,
  id: number,
  change: AgendaItemUpdate,
): Promise<AgendaItem> {
  const found = await mustFindItem(db, id);
  const { meetingId } = found.agenda;
  await checkCaller(db, caller, meetingId);
  const { position, title, notes, minutes, isDone } = change;
  const row = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        await repo.lockAgenda(tx, found.agendaId);
        const current = await mustFindItem(tx, id);
        let moved = current.position;
        let shifted: number[] = [];
        if (position !== undefined) {
          moved = clamp(position, await repo.countItems(tx, current.agendaId));
          // The items between its old and new place close up behind it.
          if (moved < current.position) {
            shifted = await repo.shiftItems(
              tx,
              current.agendaId,
              { from: moved, to: current.position - 1 },
              1,
            );
          } else if (moved > current.position) {
            shifted = await repo.shiftItems(
              tx,
              current.agendaId,
              { from: current.position + 1, to: moved },
              -1,
            );
          }
        }
        const item = await repo.updateItem(tx, id, {
          title,
          notes,
          minutes,
          isDone,
          position: moved,
        });
        return { item, shifted };
      }),
    ({ shifted }) =>
      [id, ...shifted].map((changedId) => itemChanged('updated', changedId, meetingId)),
  );
  return toItem(row.item);
}

/** Action items that came up under it stay with the agenda, under no item. */
export async function deleteItem(db: Database, events: Events, id: number): Promise<void> {
  const found = await mustFindItem(db, id);
  await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        await repo.lockAgenda(tx, found.agendaId);
        const current = await mustFindItem(tx, id);
        const retagged = await deleteTagsOf(tx, 'agenda-item', [id]);
        await repo.deleteItem(tx, id);
        const shifted = await repo.shiftItems(
          tx,
          current.agendaId,
          { from: current.position + 1 },
          -1,
        );
        return { shifted, retagged };
      }),
    ({ shifted, retagged }) => [
      itemChanged('deleted', id, found.agenda.meetingId),
      ...shifted.map((other) => itemChanged('updated', other, found.agenda.meetingId)),
      ...tagEvents(retagged),
    ],
  );
}
