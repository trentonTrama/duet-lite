// The only place approvals are read from or written to the database. Protected: a human reviews every change
// (CLAUDE.md).
import { createHash } from 'node:crypto';
import type { Approval, ApprovalStatus } from '@duet-lite/contract/types';
import type { ChangedEvent } from '@duet-lite/contract/types';
import type { Approval as ApprovalRow } from '../../generated/prisma/client.ts';
import { canonical } from '../../runner/policy.ts';

export function toApproval(row: ApprovalRow): Approval {
  return {
    id: row.id,
    runId: row.runId,
    taskId: row.taskId,
    meetingId: row.meetingId,
    conversationId: row.conversationId,
    sentByRunId: row.sentByRunId,
    tool: row.tool,
    input: isObject(row.input) ? row.input : {},
    reason: row.reason,
    status: row.status as ApprovalStatus,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    sentAt: row.sentAt?.toISOString() ?? null,
  };
}

/** Identifies one exact call: the same tool with the same input, however its keys are ordered. */
export function callKeyOf(tool: string, input: unknown): string {
  return createHash('sha256')
    .update(`${tool}\n${canonical(input)}`)
    .digest('hex');
}

/** The event that tells the app an approval changed. */
export function approvalEvent(
  change: ChangedEvent['change'],
  approval: Pick<Approval, 'id' | 'taskId' | 'meetingId' | 'conversationId'>,
): ChangedEvent {
  return {
    type: 'changed',
    change,
    resource: 'approval',
    id: approval.id,
    taskId: approval.taskId,
    meetingId: approval.meetingId,
    conversationId: approval.conversationId,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
