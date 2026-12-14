// POST /api/tool-checks: the drafts-only hook asks here before every connector call a run makes. Ported from the
// old app's hooks/drafts-only.js, which did this itself with files. Protected: a human reviews every change
// (CLAUDE.md).
//
// - A call the policy doesn't block is allowed.
// - A call it blocks outright (email, calendar, shares...) is blocked: Claude drafts it instead.
// - A Slack or Jira call is blocked and held for the user's approval, once per identical call where the run works.
// - In the run the user started by approving a call, that exact call, and only it, is allowed, once.
// - A calendar sync's run only reads: what it would need approved is blocked, never held. It has no task, meeting
//   or conversation for an approval to belong to.
import type { ToolCheck, ToolVerdict } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { Events } from '../../http/events.ts';
import { approvable, verdict } from '../../runner/policy.ts';
import { render } from '../../runner/prompts.ts';
import { approvalEvent, callKeyOf, toApproval } from './approvals.repository.ts';

// Checks hold the user's approvals one at a time, so two identical calls at once can't each add one.
let holding: Promise<unknown> = Promise.resolve();

export async function checkToolCall(
  db: Database,
  events: Events,
  runId: number,
  { tool, input }: ToolCheck,
): Promise<ToolVerdict> {
  const reason = verdict(tool);
  if (reason === null) return { decision: 'allow', message: '', approvalId: null };
  const blocked: ToolVerdict = {
    decision: 'block',
    message: render('policy/blocked', { tool, reason }),
    approvalId: null,
  };
  if (!approvable(tool)) return blocked;
  // The token only works while its run does, but the run is read anyway: a call is never held for one that's over.
  const run = await db.run.findUnique({ where: { id: runId } });
  if (run?.status !== 'running' || run.kind === 'calendar-sync') return blocked;

  const callKey = callKeyOf(tool, input);
  if (run.kind === 'approved-call' && run.approvalId !== null) {
    const sent = await sendApproved(db, events, run.id, run.approvalId, callKey);
    if (sent) {
      return {
        decision: 'allow',
        message: render('policy/approved', { approvalId: sent }),
        approvalId: sent,
      };
    }
  }

  const held = holding.then(() =>
    hold(db, events, run, {
      tool,
      // Checked as JSON by the spec's validator before it got here.
      input: input as Prisma.InputJsonObject,
      reason,
      callKey,
    }),
  );
  holding = held.catch(() => undefined);
  const approvalId = await held;
  return {
    decision: 'block',
    message: render('policy/queued', { tool, reason, approvalId }),
    approvalId,
  };
}

/** Lets the approved call through if this is the run sending it, and it's that exact call, not yet made. */
async function sendApproved(
  db: Database,
  events: Events,
  runId: number,
  approvalId: number,
  callKey: string,
): Promise<number | null> {
  const sent = await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        // Conditional, so the call goes out once however many times it's asked for.
        const { count } = await tx.approval.updateMany({
          where: { id: approvalId, status: 'approved', sentByRunId: runId, callKey },
          data: { status: 'sent', sentAt: new Date() },
        });
        return count === 1
          ? toApproval(await tx.approval.findUniqueOrThrow({ where: { id: approvalId } }))
          : null;
      }),
    (approval) => (approval ? [approvalEvent('updated', approval)] : []),
  );
  return sent?.id ?? null;
}

/** The pending approval for this call where the run works, added if there's none. */
async function hold(
  db: Database,
  events: Events,
  run: {
    id: number;
    taskId: number | null;
    meetingId: number | null;
    conversationId: number | null;
  },
  call: { tool: string; input: Prisma.InputJsonObject; reason: string; callKey: string },
): Promise<number> {
  const where = {
    taskId: run.taskId,
    meetingId: run.meetingId,
    conversationId: run.conversationId,
  };
  const pending = await db.approval.findFirst({
    where: { ...where, callKey: call.callKey, tool: call.tool, status: 'pending' },
    orderBy: { id: 'asc' },
  });
  if (pending) return pending.id;
  const added = await events.afterSave(
    async () =>
      toApproval(
        await db.approval.create({
          data: {
            ...where,
            runId: run.id,
            tool: call.tool,
            input: call.input,
            callKey: call.callKey,
            reason: call.reason,
          },
        }),
      ),
    (approval) => [approvalEvent('created', approval)],
  );
  return added.id;
}
