// Reading the Slack and Jira calls Claude asked to make, and the user's yes or no. Only the app decides
// (`x-duet-caller: ui`); a yes starts the one run that may make that exact call, once. Ported from the old app's
// decideApproval. Protected: a human reviews every change (CLAUDE.md).
import type {
  Approval,
  ApprovalStatus,
  ApprovalUpdate,
  ServerEvent,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import type { Events } from '../../http/events.ts';
import type { RunQueue } from '../../runner/runner.ts';
import * as runs from '../runs/runs.repository.ts';
import { approvalEvent, toApproval } from './approvals.repository.ts';

type Parent = 'task' | 'meeting' | 'conversation' | 'run';
const PARENT_FIELD = {
  task: 'taskId',
  meeting: 'meetingId',
  conversation: 'conversationId',
  run: 'runId',
} as const;

export async function listApprovals(db: Database, status?: ApprovalStatus): Promise<Approval[]> {
  const rows = await db.approval.findMany({
    where: status ? { status } : {},
    orderBy: { id: 'asc' },
  });
  return rows.map(toApproval);
}

export async function listApprovalsOf(
  db: Database,
  parent: Parent,
  id: number,
): Promise<Approval[]> {
  const exists =
    parent === 'run'
      ? (await db.run.count({ where: { id } })) > 0
      : await runs.parentExists(db, parent, id);
  if (!exists) throw new ApiError(404, 'not_found', `That ${parent} no longer exists.`);
  const rows = await db.approval.findMany({
    where: { [PARENT_FIELD[parent]]: id },
    orderBy: { id: 'asc' },
  });
  return rows.map(toApproval);
}

export async function getApproval(db: Database, id: number): Promise<Approval> {
  const row = await db.approval.findUnique({ where: { id } });
  if (!row) throw new ApiError(404, 'not_found', 'That approval no longer exists.');
  return toApproval(row);
}

/**
 * The user's decision. A yes, to one `pending` or `failed`, adds the run that sends it, in the same transaction, so
 * an approval is never `approved` without the one run that may use it. A no is only for one still `pending`.
 */
export async function decideApproval(
  db: Database,
  events: Events,
  queue: RunQueue,
  id: number,
  { status, note }: ApprovalUpdate,
): Promise<Approval> {
  const decided = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        const row = await tx.approval.findUnique({ where: { id }, include: { run: true } });
        if (!row) throw new ApiError(404, 'not_found', 'That approval no longer exists.');
        const allowed = status === 'approved' ? ['pending', 'failed'] : ['pending'];
        const now = new Date();
        if (status === 'rejected') {
          const reason = note?.trim() ? note.trim() : null;
          const changed = await tx.approval.updateMany({
            where: { id, status: { in: allowed } },
            data: { status, note: reason, decidedAt: now },
          });
          if (changed.count !== 1) throw conflict(row.status);
          return {
            approval: toApproval(await tx.approval.findUniqueOrThrow({ where: { id } })),
            run: null,
          };
        }
        if (note != null) {
          throw new ApiError(400, 'bad_request', 'A note is only for saying no.');
        }
        const sender = await runs.createRun(tx, {
          agentId: row.run.agentId,
          kind: 'approved-call',
          approvalId: id,
          taskId: row.taskId,
          // A run works on a task or a meeting: a task's approval is sent in the task.
          meetingId: row.taskId === null ? row.meetingId : null,
          conversationId: row.conversationId,
        });
        // Conditional, so two yeses at once can't both start a run.
        const changed = await tx.approval.updateMany({
          where: { id, status: { in: allowed } },
          data: { status, note: null, decidedAt: now, sentByRunId: sender.id, sentAt: null },
        });
        if (changed.count !== 1) throw conflict(row.status);
        return {
          approval: toApproval(await tx.approval.findUniqueOrThrow({ where: { id } })),
          run: sender,
        };
      }),
    ({ approval, run }): ServerEvent[] => [
      approvalEvent('updated', approval),
      ...(run ? [{ type: 'run' as const, run }] : []),
    ],
  );
  // After the transaction commits, so the runner sees the run.
  if (decided.run) queue.kick();
  return decided.approval;
}

/**
 * Once the run sending an approved call has ended, however it ended: if the call didn't go out, the approval can't be
 * used any more and needs a new yes.
 */
export async function failUnsent(db: Database, events: Events, runId: number): Promise<void> {
  await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        const { count } = await tx.approval.updateMany({
          where: { sentByRunId: runId, status: 'approved' },
          data: { status: 'failed' },
        });
        return count > 0 ? tx.approval.findMany({ where: { sentByRunId: runId } }) : [];
      }),
    (rows) => rows.map((row) => approvalEvent('updated', toApproval(row))),
  );
}

const conflict = (status: string) =>
  new ApiError(409, 'conflict', `That approval is already ${status}.`);
