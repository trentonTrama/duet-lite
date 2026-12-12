// Approvals: the Slack and Jira calls Claude asks the user to approve, and the drafts-only hook's checks.
// Protected: a human reviews every change (CLAUDE.md).
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import type { RunQueue } from '../../runner/runner.ts';
import {
  decideApproval,
  getApproval,
  listApprovals,
  listApprovalsOf,
} from './approvals.service.ts';
import { checkToolCall } from './tool-checks.service.ts';

export function approvalsRoutes(db: Database, events: Events, queue: RunQueue) {
  return {
    checkToolCall: async (request, reply) => {
      // The guard lets only a run's hook this far (`x-duet-caller: hook`); checked again, since the run is the
      // caller's and the verdict is about it.
      const { caller } = request;
      if (caller.kind !== 'run') throw new ApiError(403, 'forbidden', 'Only a run’s hook may ask.');
      reply.code(200).send(await checkToolCall(db, events, caller.runId, request.body));
    },
    listApprovals: async (request, reply) => {
      reply.code(200).send(await listApprovals(db, request.query?.status));
    },
    listTaskApprovals: async (request, reply) => {
      reply.code(200).send(await listApprovalsOf(db, 'task', request.params.taskId));
    },
    listMeetingApprovals: async (request, reply) => {
      reply.code(200).send(await listApprovalsOf(db, 'meeting', request.params.meetingId));
    },
    listConversationApprovals: async (request, reply) => {
      reply
        .code(200)
        .send(await listApprovalsOf(db, 'conversation', request.params.conversationId));
    },
    listRunApprovals: async (request, reply) => {
      reply.code(200).send(await listApprovalsOf(db, 'run', request.params.runId));
    },
    getApproval: async (request, reply) => {
      reply.code(200).send(await getApproval(db, request.params.approvalId));
    },
    // Only the app gets here (`x-duet-caller: ui`): a run can never approve its own calls.
    updateApproval: async (request, reply) => {
      reply
        .code(200)
        .send(await decideApproval(db, events, queue, request.params.approvalId, request.body));
    },
  } satisfies Handlers;
}
