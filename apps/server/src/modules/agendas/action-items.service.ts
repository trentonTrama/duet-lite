// Action items: what people in a meeting agreed to do. Each belongs to an agenda, may have come up under one of its
// items, and may be done by a task. Finishing the task doesn't finish the action item: they're separate.
import type {
  ActionItem,
  ActionItemCreate,
  ActionItemStatus,
  ActionItemUpdate,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { deleteTagsOf, tagEvents } from '../conversations/tags.service.ts';
import { personForOwner } from '../people/match.ts';
import * as repo from './action-items.repository.ts';
import { findAgenda, lockAgenda, meetingExists, type Db } from './agendas.repository.ts';
import { type Caller, checkCaller } from './agendas.service.ts';

const actionItemChanged = (
  change: 'created' | 'updated' | 'deleted',
  id: number,
  meetingId: number,
  taskId: number | null,
) =>
  changed({ change, resource: 'action-item', id, meetingId, ...(taskId !== null && { taskId }) });

function toActionItem(row: repo.ActionItemRow): ActionItem {
  return {
    id: row.id,
    agendaId: row.agendaId,
    title: row.title,
    owner: row.owner,
    personId: row.personId,
    dueOn: row.dueOn,
    status: row.status as ActionItemStatus,
    agendaItemId: row.agendaItemId,
    // Deleting a task only hides it, so the link is cleared here: a deleted task is no task.
    taskId: row.task && row.task.deletedAt === null ? row.taskId : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const notFound = (what: string) => new ApiError(404, 'not_found', `That ${what} no longer exists.`);

async function mustFindAgenda(db: Db, id: number) {
  const agenda = await findAgenda(db, id);
  if (!agenda) throw notFound('agenda');
  return agenda;
}

async function mustFind(db: Db, id: number) {
  const row = await repo.findActionItem(db, id);
  if (!row) throw notFound('action item');
  return row;
}

/** The item it came up under must be on the same agenda, and its task must be there. */
async function checkLinks(
  db: Db,
  agendaId: number,
  links: { agendaItemId?: number | null; taskId?: number | null; personId?: number | null },
): Promise<void> {
  const { agendaItemId, taskId, personId } = links;
  if (agendaItemId != null && (await repo.agendaOfItem(db, agendaItemId))?.agendaId !== agendaId) {
    throw new ApiError(400, 'bad_request', 'That agenda item isn’t on this action item’s agenda.', {
      agendaItemId,
    });
  }
  if (taskId != null && !(await repo.taskExists(db, taskId))) {
    throw new ApiError(400, 'bad_request', `There’s no task ${taskId}.`, { taskId });
  }
  if (personId != null && !(await repo.personExists(db, personId))) {
    throw new ApiError(400, 'bad_request', `There’s no person ${personId}.`, { personId });
  }
}

/** A day on its own, such as 2027-03-05: the format check lets through days that don't exist. */
function checkDueOn(dueOn: string | null | undefined): void {
  if (dueOn == null) return;
  const day = new Date(`${dueOn}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== dueOn) {
    throw new ApiError(400, 'bad_request', `${dueOn} isn’t a day.`, { dueOn });
  }
}

const list = async (db: Db, where: Parameters<typeof repo.findActionItems>[1]) =>
  (await repo.findActionItems(db, where)).map(toActionItem);

export function listActionItems(db: Database, status?: ActionItemStatus): Promise<ActionItem[]> {
  return list(db, status === undefined ? {} : { status });
}

export async function listAgendaActionItems(db: Database, agendaId: number) {
  await mustFindAgenda(db, agendaId);
  return list(db, { agendaId });
}

export async function listAgendaItemActionItems(db: Database, agendaItemId: number) {
  if (!(await repo.agendaOfItem(db, agendaItemId))) throw notFound('agenda item');
  return list(db, { agendaItemId });
}

export async function listMeetingActionItems(db: Database, meetingId: number) {
  if (!(await meetingExists(db, meetingId))) throw notFound('meeting');
  return list(db, { agenda: { meetingId } });
}

export async function listTaskActionItems(db: Database, taskId: number) {
  if (!(await repo.taskExists(db, taskId))) throw notFound('task');
  return list(db, { taskId });
}

/** What they agreed to do, in every meeting, latest first. Whether the person exists is the caller's to check. */
export async function listPersonActionItems(db: Database, personId: number) {
  return (await list(db, { personId })).reverse();
}

export async function getActionItem(db: Database, id: number): Promise<ActionItem> {
  return toActionItem(await mustFind(db, id));
}

export async function createActionItem(
  db: Database,
  events: Events,
  caller: Caller,
  agendaId: number,
  input: ActionItemCreate,
): Promise<ActionItem> {
  const { meetingId } = await mustFindAgenda(db, agendaId);
  await checkCaller(db, caller, meetingId);
  checkDueOn(input.dueOn);
  const row = await events.afterSave(
    // Checked and saved together, with the agenda locked: an agenda item deleted meanwhile is a 400, not a 500.
    () =>
      db.$transaction(async (tx) => {
        await lockAgenda(tx, agendaId);
        await checkLinks(tx, agendaId, input);
        const owner = input.owner ?? null;
        return repo.createActionItem(tx, {
          agendaId,
          title: input.title,
          owner,
          // Claude's summary names the owner: the person is found from it, unless the app chose one.
          personId:
            input.personId !== undefined
              ? input.personId
              : await personForOwner(tx, meetingId, owner),
          dueOn: input.dueOn ?? null,
          status: input.status ?? 'open',
          agendaItemId: input.agendaItemId ?? null,
          taskId: input.taskId ?? null,
        });
      }),
    (saved) => [actionItemChanged('created', saved.id, meetingId, saved.taskId)],
  );
  return toActionItem(row);
}

/** To give it a task, add the task, then set `taskId` here. */
export async function updateActionItem(
  db: Database,
  events: Events,
  id: number,
  change: ActionItemUpdate,
): Promise<ActionItem> {
  const found = await mustFind(db, id);
  checkDueOn(change.dueOn);
  const { title, owner, dueOn, status, agendaItemId, taskId } = change;
  const row = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        await lockAgenda(tx, found.agendaId);
        await checkLinks(tx, found.agendaId, change);
        // A new owner is a new person, found from the name unless the app chose one.
        const personId =
          change.personId !== undefined
            ? change.personId
            : owner !== undefined && owner !== found.owner
              ? await personForOwner(tx, found.agenda.meetingId, owner)
              : undefined;
        return repo.updateActionItem(tx, id, {
          title,
          owner,
          personId,
          dueOn,
          status,
          agendaItemId,
          taskId,
        });
      }),
    (saved) => {
      const { meetingId } = found.agenda;
      // The task it had hears too, when it changes: its list of action items lost one.
      const tasks = new Set([found.taskId, saved.taskId]);
      return [...tasks].map((task) => actionItemChanged('updated', id, meetingId, task));
    },
  );
  return toActionItem(row);
}

/** Its task stays. */
export async function deleteActionItem(db: Database, events: Events, id: number): Promise<void> {
  const found = await mustFind(db, id);
  await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        const retagged = await deleteTagsOf(tx, 'action-item', [id]);
        await repo.deleteActionItem(tx, id);
        return retagged;
      }),
    (retagged) => [
      actionItemChanged('deleted', id, found.agenda.meetingId, found.taskId),
      ...tagEvents(retagged),
    ],
  );
}
