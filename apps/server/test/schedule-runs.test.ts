// A schedule's run: the Scheduler starts it through the runner, and it makes its task, or posts in its
// conversation and answers there. With a scripted CLI: never a real, billed run.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Run } from '@duet-lite/contract/types';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { scheduleStarter } from '../src/modules/runs/schedule-runs.ts';
import { Scheduler } from '../src/modules/schedules/scheduler.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db, folder } = await runnerDatabase();
// Schedules are the built-in agent's to run.
await db.agent.updateMany({ data: { isBuiltIn: true } });
const tokens = new Tokens();
const events = new RecordingEvents();
const cli = scriptedCli();
const runner = new Runner({ config, db, events, tokens, cli });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());
const scheduler = new Scheduler(db, events, scheduleStarter(db, runner), { log: () => {} });

async function call<T>(options: InjectOptions, status = 200): Promise<T> {
  const headers = { host: 'localhost:4320', 'x-duet-token': tokens.app };
  const response = await app.inject({ ...options, headers });
  expect(response.statusCode, response.body).toBe(status);
  return response.json<T>();
}
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
};
const lastRun = () => db.run.findFirstOrThrow({ orderBy: { id: 'desc' } });
const messagesIn = (conversationId: number | null) =>
  db.message.findMany({ where: { conversationId: conversationId ?? 0 }, orderBy: { id: 'asc' } });
/** Due a minute ago. */
const dueSchedule = (data: { title: string; instructions: string; conversationId?: number }) =>
  db.schedule.create({
    data: { cron: '0 9 * * *', cwd: folder, nextRunAt: new Date(Date.now() - 60_000), ...data },
  });

async function answer(index: number, text: string, sessionId: string) {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: sessionId });
  cli.runs[index]?.write({ type: 'result', result: text, is_error: false, session_id: sessionId });
  cli.runs[index]?.exit(0);
  await runner.idle();
}

test('a due schedule makes its task, and Claude does it there', async () => {
  const schedule = await dueSchedule({
    title: 'Weekly digest',
    instructions: 'Sum up what changed on my TODOs this week.',
  });
  const at = cli.runs.length;
  await scheduler.tick();
  await cli.started(at + 1);

  const run = await lastRun();
  expect(run).toMatchObject({ kind: 'schedule', scheduleId: schedule.id, trigger: 'schedule' });
  const task = await db.task.findFirstOrThrow({ where: { scheduleId: schedule.id } });
  expect(task.title).toMatch(/^Weekly digest · \w{3} \d+, \d+:\d\d [AP]M$/);
  expect(task).toMatchObject({ description: schedule.instructions, cwd: folder });
  expect(run.taskId).toBe(task.id);
  expect(flag(at, '-p')).toContain('Sum up what changed on my TODOs this week.');
  expect(flag(at, '-p')).toContain('Do the task.');
  expect(flag(at, '--append-system-prompt')).toContain(`This conversation is task #${task.id}`);
  expect(flag(at, '--settings')).toContain('drafts-only');

  await answer(at, 'Three TODOs moved.', 'sess-digest');
  const [message] = await messagesIn(run.conversationId);
  expect(message).toMatchObject({ author: 'agent', runId: run.id, body: 'Three TODOs moved.' });
  // Not a TODO, so nothing plans it.
  expect(await db.run.count({ where: { taskId: task.id } })).toBe(1);
});

test('a schedule with a task’s conversation posts there, and Claude answers in the task’s session', async () => {
  const task = await db.task.create({ data: { title: 'Plan the offsite', cwd: folder } });
  const conversation = await db.conversation.create({ data: { taskId: task.id } });
  await dueSchedule({
    title: 'Morning check',
    instructions: 'Any replies from the venues?',
    conversationId: conversation.id,
  });
  const at = cli.runs.length;
  await scheduler.tick();
  await cli.started(at + 1);
  // In the task's lane, so it never runs beside the task's own runs.
  expect(await lastRun()).toMatchObject({ taskId: task.id, conversationId: conversation.id });
  expect(flag(at, '-p')).toContain('Any replies from the venues?');
  await answer(at, 'Not yet.', 'sess-offsite');
  expect((await messagesIn(conversation.id)).map(({ author, body }) => ({ author, body }))).toEqual(
    [
      { author: 'system', body: '**⏰ Morning check**\n\nAny replies from the venues?' },
      { author: 'agent', body: 'Not yet.' },
    ],
  );
});

test('a standalone conversation’s schedule is answered there; the user can run one now', async () => {
  const conversation = await db.conversation.create({ data: { title: 'Ideas' } });
  const schedule = await db.schedule.create({
    data: {
      title: 'Daily idea',
      cron: '0 9 * * *',
      cwd: folder,
      instructions: 'One idea for the offsite.',
      conversationId: conversation.id,
      isEnabled: false,
    },
  });
  const at = cli.runs.length;
  const run = await call<Run>(
    { method: 'POST', url: `/api/schedules/${String(schedule.id)}/runs` },
    201,
  );
  expect(run).toMatchObject({ kind: 'schedule', trigger: 'user', taskId: null });
  await cli.started(at + 1);
  // duet-lite's own note isn't something the agent missed: the instructions are the message.
  expect(flag(at, '-p')).toBe('One idea for the offsite.');
  expect(flag(at, '--append-system-prompt')).toContain('This is a conversation in duet-lite');
  await answer(at, 'A lake swim.', 'sess-ideas');
  expect((await messagesIn(conversation.id)).at(-1)).toMatchObject({ body: 'A lake swim.' });

  await call({ method: 'POST', url: '/api/schedules/999/runs' }, 404);
});

test('a schedule deleted before its run starts fails the run, saying why', async () => {
  const schedule = await dueSchedule({ title: 'Gone', instructions: 'Never mind.' });
  // Waiting, as if the runner hadn't got to it yet; then the schedule goes. The run keeps its record.
  const run = await db.run.create({
    data: {
      agentId: (await db.agent.findFirstOrThrow()).id,
      kind: 'schedule',
      scheduleId: schedule.id,
      trigger: 'catch-up',
    },
  });
  await db.schedule.delete({ where: { id: schedule.id } });
  runner.kick();
  await runner.idle();
  expect(await db.run.findUnique({ where: { id: run.id } })).toMatchObject({
    status: 'failed',
    error: expect.stringContaining('That schedule no longer exists.') as unknown,
  });
});

test('a task with Claude off gets no post and no answer from its schedule', async () => {
  const task = await db.task.create({
    data: { title: 'Renew passport', cwd: folder, isClaudeEnabled: false },
  });
  const conversation = await db.conversation.create({ data: { taskId: task.id } });
  await dueSchedule({
    title: 'Nudge',
    instructions: 'Check the form.',
    conversationId: conversation.id,
  });
  const at = cli.runs.length;
  await scheduler.tick();
  await runner.idle();
  expect(cli.runs).toHaveLength(at);
  expect(await lastRun()).toMatchObject({
    taskId: task.id,
    status: 'failed',
    error: expect.stringContaining('Claude is off for this task') as unknown,
  });
  expect(await messagesIn(conversation.id)).toEqual([]);
});
