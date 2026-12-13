// The runs on a task that tidy its session or run a saved prompt: compact, fresh, the plan check, and prompt.
// Plan and reply are in task-runs.ts, which these share their setting and their messages with.
import type { Run, TaskRunCreate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import type { Outcome } from '../../runner/stream.ts';
import * as prompts from '../../runner/task-prompts.ts';
import type { Invocation, RunWork } from '../../runner/work.ts';
import { FRESH_START, infoOf, sessionOf, type Session, type TaskRow } from './task-context.ts';

/** What these kinds use of TaskRuns. */
export interface TaskRunTools {
  /** What every run on a task is sent, with this prompt. */
  invoke(
    run: Run,
    activity: string | ((session: Session) => string),
    prompt: (task: TaskRow, session: Session) => string | Promise<string>,
  ): Promise<Invocation>;
  /** Claude's final message, in the run's conversation, as the old app posted replies. */
  post(run: Run, outcome: Outcome, options?: { split?: boolean }): Promise<void>;
  /** A message of the run's agent in its conversation. */
  say(run: Run, kind: 'status' | 'error', body: string): Promise<void>;
}

const badRequest = (message: string) => new ApiError(400, 'bad_request', message);

/** What a kind needs before it's added, and the fields it adds with. Throws 400 when it can't start. */
export async function startFields(
  db: Database,
  task: TaskRow,
  body: TaskRunCreate,
  agentId: number,
): Promise<{ promptId: number | null; instructions: string | null; opening: string | null }> {
  const instructions = body.instructions?.trim() || null;
  if (body.kind === 'compact' || body.kind === 'fresh') {
    // Only a session's next run could compact it or move on from it: queued now, it runs after that one.
    const { sessionId } = await sessionOf(db, { agentId }, { taskId: task.id });
    if (sessionId === null) {
      throw badRequest(
        body.kind === 'compact'
          ? 'Nothing to compact yet: this task has no Claude session.'
          : 'This task has no Claude session yet: its next message starts one.',
      );
    }
  }
  if (body.kind !== 'prompt') return { promptId: null, instructions, opening: null };
  const prompt =
    body.promptId == null ? null : await db.prompt.findUnique({ where: { id: body.promptId } });
  if (!prompt) throw badRequest('That saved prompt no longer exists.');
  if (prompt.place !== 'task') {
    throw badRequest(`“${prompt.title}” starts a new task: add a task from it instead.`);
  }
  // What the old app posted in the thread for an action, so the conversation shows what was asked.
  const opening = `**${prompt.icon} ${prompt.title}**\n\n${prompt.instructions}${instructions ? `\n\n${instructions}` : ''}`;
  return { promptId: prompt.id, instructions, opening };
}

/** What compact and fresh need: they do the same to a task's session as to a standalone conversation's. */
export interface SessionTools {
  invoke(run: Run, activity: string, prompt: () => string): Promise<Invocation>;
  say(run: Run, kind: 'status' | 'error', body: string): Promise<void>;
}

export function registerKinds(
  runner: Runner,
  db: Database,
  queue: RunQueue,
  tools: TaskRunTools,
): void {
  const { compact, fresh } = sessionKinds(tools);
  runner.register('compact', compact);
  runner.register('fresh', fresh);
  // Posts nothing: the plan steps it changes show for themselves.
  runner.register('plan-check', {
    prepare: (run) => tools.invoke(run, 'Updating the plan…', () => prompts.planCheckPrompt()),
  });
  runner.register('prompt', {
    prepare: (run) =>
      tools.invoke(run, 'Thinking…', async (task, session) => {
        const saved =
          run.promptId === null
            ? null
            : await db.prompt.findUnique({ where: { id: run.promptId } });
        if (!saved) throw new Error('That saved prompt no longer exists.');
        const message = [saved.instructions, run.instructions].filter(Boolean).join('\n\n');
        return session.sessionId === null
          ? prompts.newSessionPrompt(infoOf(task), session.handoff, message)
          : message;
      }),
    // A saved prompt was a message in the old app, so its answer gets the same plan check as a reply.
    finish: async (run, outcome) => {
      await tools.post(run, outcome);
      await checkPlanAfter(db, queue, run, outcome);
    },
  });
}

export function sessionKinds(tools: SessionTools): { compact: RunWork; fresh: RunWork } {
  const compact: RunWork = {
    prepare: (run) => tools.invoke(run, 'Compacting context…', () => '/compact'),
    finish: (run, outcome) =>
      outcome.isError
        ? tools.say(run, 'error', `Compaction failed.\n\n${outcome.text}`)
        : tools.say(run, 'status', compacted(outcome)),
  };
  const fresh: RunWork = {
    prepare: (run) => tools.invoke(run, 'Writing handoff summary…', () => prompts.handoffPrompt()),
    // A failed fresh run doesn't count (task-context.ts), so the session carries on.
    finish: (run, outcome) =>
      outcome.isError
        ? tools.say(
            run,
            'error',
            `Couldn’t write the handoff summary, so the session was kept.\n\n${outcome.text}`,
          )
        : tools.say(run, 'status', `${FRESH_START}\n\n${outcome.text.trim()}`),
  };
  return { compact, fresh };
}

/**
 * After a reply on a TODO with a plan that didn't touch it: a quiet check that the plan still matches, as the old
 * app did. Only once nothing else waits on the task, so a burst of messages costs one check.
 */
export async function checkPlanAfter(
  db: Database,
  queue: RunQueue,
  run: Run,
  outcome: Outcome,
): Promise<void> {
  if (outcome.isError || outcome.sessionId === null || run.taskId === null) return;
  const task = await db.task.findFirst({
    where: { id: run.taskId, deletedAt: null, isClaudeEnabled: true, scheduleId: null },
    select: { id: true },
  });
  if (!task) return;
  const since = run.startedAt ? new Date(run.startedAt) : new Date(0);
  const [steps, touched, waiting] = await Promise.all([
    db.planStep.count({ where: { taskId: task.id } }),
    db.planStep.count({ where: { taskId: task.id, updatedAt: { gte: since } } }),
    db.run.count({ where: { taskId: task.id, status: 'queued' } }),
  ]);
  if (steps === 0 || touched > 0 || waiting > 0) return;
  await queue.add({
    agentId: run.agentId,
    kind: 'plan-check',
    taskId: task.id,
    conversationId: run.conversationId,
    trigger: 'system',
  });
}

function compacted(outcome: Outcome): string {
  const tokens = (count: number) => `${(count / 1000).toFixed(1)}k`;
  const change = outcome.compacted;
  return change
    ? `Compacted the conversation: ${tokens(change.preTokens)} → ${tokens(change.postTokens)} tokens. Same session, older turns are now a summary.`
    : 'Compacted the conversation.';
}
