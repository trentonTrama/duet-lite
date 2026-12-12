// Approvals: the Slack and Jira calls Claude asks the user to approve, and the drafts-only hook's checks.
// Protected: a human reviews every change (CLAUDE.md).
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import type { Events } from '../../http/events.ts';
import { notBuilt, type Handlers } from '../../http/handlers.ts';
import { checkToolCall } from './tool-checks.service.ts';

export function approvalsRoutes(db: Database, events: Events) {
  return {
    checkToolCall: async (request, reply) => {
      // The guard lets only a run's hook this far (`x-duet-caller: hook`); checked again, since the run is the
      // caller's and the verdict is about it.
      const { caller } = request;
      if (caller.kind !== 'run') throw new ApiError(403, 'forbidden', 'Only a run’s hook may ask.');
      reply.code(200).send(await checkToolCall(db, events, caller.runId, request.body));
    },
    // Reading and deciding approvals, and the run that sends an approved call: the next item of #38.
    listApprovals: notBuilt,
    listTaskApprovals: notBuilt,
    listMeetingApprovals: notBuilt,
    listConversationApprovals: notBuilt,
    listRunApprovals: notBuilt,
    getApproval: notBuilt,
    updateApproval: notBuilt,
  } satisfies Handlers;
}
