// A schedule's run, as the old app ran one: with no conversation it makes a task (its title and when) for Claude to
// do; with one, it posts its instructions there and Claude answers them, in that conversation's session.
import type { Run } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import * as prompts from '../../runner/task-prompts.ts';
import type { RunWork } from '../../runner/work.ts';
import { agentsRepository } from '../conversations/agents.repository.ts';
import type { RunStarter, ScheduleRun } from '../schedules/scheduler.ts';
import { writeMessage } from './run-messages.ts';
import { toRun } from './runs.repository.ts';
import { findTask, infoOf } from './task-context.ts';
import type { TaskRuns } from './task-runs.ts';

/** A schedule's run, from the Scheduler or by the user. */
type NewScheduleRun = Omit<ScheduleRun, 'trigger'> & { trigger: ScheduleRun['trigger'] | 'user' };

/**
 * Adds a schedule's run where it will work, so it waits its turn with the other runs there: a task's conversation
 * is the task's lane, not the conversation's.
 */
async function addScheduleRun(db: Database, queue: RunQueue, run: NewScheduleRun): Promise<Run> {
  const conversation =
    run.conversationId === null
      ? null
      : await db.conversation.findUnique({
          where: { id: run.conversationId },
          select: { taskId: true, meetingId: true },
        });
  return queue.add({
    ...run,
    taskId: conversation?.taskId ?? null,
    meetingId: conversation?.meetingId ?? null,
  });
}

/** The Scheduler's RunStarter: through the runner. */
export const scheduleStarter = (db: Database, queue: RunQueue): RunStarter => ({
  add: (run) => addScheduleRun(db, queue, run),
});

/** createScheduleRun: the schedule's run now, by the user, whether or not it's on. */
export async function runScheduleNow(db: Database, queue: RunQueue, scheduleId: number) {
  const schedule = await db.schedule.findUnique({ where: { id: scheduleId } });
  if (!schedule) throw new ApiError(404, 'not_found', 'That schedule no longer exists.');
  return addScheduleRun(db, queue, {
    agentId: await agentsRepository(db).claudeId(),
    kind: 'schedule',
    scheduleId,
    conversationId: schedule.conversationId,
    trigger: 'user',
  });
}

export function registerSchedule(runner: Runner, db: Database, events: Events, tasks: TaskRuns) {
  // A reply in the place the run posts in: the task's, or a standalone conversation's (both registered first).
  const reply = runner.workOf('reply');
  if (!reply) throw new Error('Register replies before schedules.');
  const work: RunWork = {
    prepare: async (run) => {
      const schedule =
        run.scheduleId === null
          ? null
          : await db.schedule.findUnique({ where: { id: run.scheduleId } });
      if (!schedule) throw new Error('That schedule no longer exists.');
      if (run.meetingId !== null) {
        throw new Error('A schedule can’t post in a meeting’s conversation yet.');
      }
      if (run.conversationId === null) {
        const placed = await makeTask(db, events, tasks, run, schedule);
        return tasks.invoke(placed, 'Working…', (task) => prompts.startTaskPrompt(infoOf(task)));
      }
      // A task's conversation answers only while the task is there with Claude on, as the user's messages do.
      // Checked before posting, so a post nothing will answer isn't left behind.
      if (run.taskId !== null) {
        const task = await findTask(db, run.taskId);
        if (!task) throw new Error('That task no longer exists.');
        if (!task.isClaudeEnabled) {
          throw new Error('Claude is off for this task, so its schedule didn’t post.');
        }
      }
      // What the old app posted in the thread, so the conversation shows what was asked, and by what.
      const opening = `**⏰ ${schedule.title}**\n\n${schedule.instructions}`;
      await writeMessage(db, events, 'system', run.conversationId, 'message', opening);
      const instructions = schedule.instructions;
      await db.run.update({ where: { id: run.id }, data: { instructions } });
      return reply.prepare({ ...run, instructions });
    },
    // The runner reads the run again for this, so it has the task the run made.
    finish: (run, outcome) => reply.finish?.(run, outcome) ?? Promise.resolve(),
  };
  runner.register('schedule', work);
}

/** The schedule's task for this run, as the old app named it, and the run on it from now on. */
async function makeTask(
  db: Database,
  events: Events,
  tasks: TaskRuns,
  run: Run,
  schedule: { id: number; title: string; instructions: string; cwd: string },
): Promise<Run> {
  const made = await events.afterSave(
    () =>
      db.task.create({
        data: {
          title: `${schedule.title} · ${whenLabel(new Date())}`,
          description: schedule.instructions,
          cwd: schedule.cwd,
          scheduleId: schedule.id,
        },
      }),
    (task) => [changed({ change: 'created', resource: 'task', id: task.id, taskId: task.id })],
  );
  const task = await findTask(db, made.id);
  if (!task) throw new Error('The schedule’s task went before it started.');
  const conversationId = await tasks.mainConversation(task, run.agentId);
  // The run keeps the lane it started in (`run:<id>`) until it ends: a message the user sends the new task
  // meanwhile is answered beside it. Rare, as the task is minutes old; the runner would have to move lanes.
  const placed = await events.afterSave(
    () => db.run.update({ where: { id: run.id }, data: { taskId: task.id, conversationId } }),
    (row) => [{ type: 'run' as const, run: toRun(row) }],
  );
  return toRun(placed);
}

/** "Dec 12, 9:00 AM", as the old app labelled a schedule's tasks. */
const whenLabel = (at: Date) =>
  at.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
