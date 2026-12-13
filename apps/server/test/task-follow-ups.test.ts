// Around a TODO's own work: naming one added without a title, lessons once it's done, and telling the TODO it's
// inside when it's done. With a scripted CLI: never a real, billed run.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Run, Task } from '@duet-lite/contract/types';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, eventually, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db, folder } = await runnerDatabase();
const tokens = new Tokens();
const events = new RecordingEvents();
const cli = scriptedCli();
const runner = new Runner({ config, db, events, tokens, cli });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());

async function call<T>(options: InjectOptions, status = 200): Promise<T> {
  const headers = { host: 'localhost:4320', 'x-duet-token': tokens.app };
  const response = await app.inject({ ...options, headers });
  expect(response.statusCode, response.body).toBe(status);
  return response.json<T>();
}
const addTask = (payload: object) =>
  call<Task>({ method: 'POST', url: '/api/tasks', payload: { cwd: folder, ...payload } }, 201);
const setStatus = (id: number, status: string) =>
  call<Task>({ method: 'PATCH', url: `/api/tasks/${id}`, payload: { status } });
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args[args.indexOf(name) + 1];
};
const runsOf = (taskId: number) => db.run.findMany({ where: { taskId }, orderBy: { id: 'asc' } });

/** Ends the CLI start at `index` with this answer. `idle` waits until the runner has saved it. */
async function answer(index: number, text: string, idle = true) {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: 'sess-1' });
  cli.runs[index]?.write({ type: 'result', result: text, is_error: false, session_id: 'sess-1' });
  cli.runs[index]?.exit(0);
  if (idle) await runner.idle();
}

test('a TODO added without a title is named in one quick call, then planned with its name', async () => {
  const at = cli.runs.length;
  const task = await addTask({ description: 'need to sort out where the team stays in march' });
  expect(task.isTitlePending).toBe(true);
  await cli.started(at + 1);
  const args = cli.runs[at]?.options.args ?? [];
  expect(flag(at, '-p')).toContain('Write a short title for this TODO');
  expect(flag(at, '--tools')).toBe('');
  expect(args).toContain('--no-session-persistence');
  // All three drafts-only layers, even with no tools.
  expect(flag(at, '--settings')).toContain('drafts-only');
  expect(flag(at, '--append-system-prompt')).toBeTruthy();
  expect(cli.runs[at]?.options.env.DUET_RUN_TOKEN).toBeUndefined();

  await answer(at, '"Book the team’s March hotel."', false);
  await eventually(
    async () => !(await db.task.findUniqueOrThrow({ where: { id: task.id } })).isTitlePending,
  );
  expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).title).toBe(
    'Book the team’s March hotel',
  );
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toContain(`TODO #${task.id} on my list: Book the team’s March hotel`);
  await answer(at + 1, 'Planned.');
});

test('a title the user gives while Claude names it stays', async () => {
  const at = cli.runs.length;
  const task = await addTask({
    description: 'order shirts for the offsite',
    isClaudeEnabled: false,
  });
  await cli.started(at + 1);
  await call({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { title: 'Shirts' } });
  await answer(at, 'Order team shirts', false);
  // Two updates: the user's title, then Claude done naming it.
  const updated = () =>
    events.sent.filter((e) => 'id' in e && e.id === task.id && e.change === 'updated').length;
  await eventually(() => updated() >= 2);
  expect(await db.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({
    title: 'Shirts',
    isTitlePending: false,
  });
  // Claude is off for it, so nothing plans it.
  expect(await runsOf(task.id)).toEqual([]);
});

test('lessons need a session, carry the wrap-up notes, and come back as one message', async () => {
  const off = await addTask({ title: 'Renew passport', isClaudeEnabled: false });
  await db.task.update({ where: { id: off.id }, data: { isClaudeEnabled: true } });
  await call(
    { method: 'POST', url: `/api/tasks/${off.id}/runs`, payload: { kind: 'lessons' } },
    400,
  );

  const at = cli.runs.length;
  const task = await addTask({ title: 'Book the venue' });
  await answer(at, 'Planned.');
  const [plan] = await runsOf(task.id);
  const conversation = `/api/conversations/${plan?.conversationId ?? 0}/messages`;
  await setStatus(task.id, 'done');
  await call(
    {
      method: 'POST',
      url: conversation,
      payload: { body: 'Lake house, booked.', kind: 'wrap-up' },
    },
    201,
  );
  const lessons = await call<Run>(
    { method: 'POST', url: `/api/tasks/${task.id}/runs`, payload: { kind: 'lessons' } },
    201,
  );
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toMatch(
    /^This TODO is now done\.\n\nMy wrap-up notes:\n\nLake house, booked\./,
  );
  expect(flag(at + 1, '--resume')).toBe('sess-1');
  await answer(at + 1, 'Ask about parking first.\n@@ Saved\nOne memory.');
  const last = await db.message.findFirst({ where: { runId: lessons.id } });
  expect(last?.body).toBe('Ask about parking first.\n**Saved**\nOne memory.');
});

test('a TODO done inside another tells it, and Claude takes it from there', async () => {
  const at = cli.runs.length;
  const parent = await addTask({ title: 'Plan the offsite' });
  await answer(at, 'Planned.');
  await db.planStep.create({ data: { taskId: parent.id, title: 'Book rooms' } });
  const child = await addTask({ title: 'Book rooms', parentId: parent.id, isClaudeEnabled: false });

  await setStatus(child.id, 'done');
  const [, told] = await runsOf(parent.id);
  expect(told).toMatchObject({ kind: 'reply', trigger: 'system' });
  const note = await db.message.findFirst({
    where: { conversationId: told?.conversationId ?? 0 },
    orderBy: { id: 'desc' },
  });
  expect(note).toMatchObject({
    author: 'system',
    kind: 'status',
    body: `✓ **Sub-TODO done:** #${child.id} Book rooms`,
  });
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toBe(
    `Sub-TODO #${child.id} "Book rooms" is done.\n\nUpdate the action plan (tick the matching step), do the steps of yours and the waiting ones this unblocks now (look things up and prepare drafts — never send), and tell me what's next for me.`,
  );
  expect(flag(at + 1, '--resume')).toBe('sess-1');
  // Its plan has a step the reply didn't touch, so a plan check follows.
  await answer(at + 1, 'Next: pay the deposit.', false);
  await answer(at + 2, 'No change');

  // Done again, or a parent that's closed: nothing more.
  await setStatus(child.id, 'done');
  await setStatus(parent.id, 'dismissed');
  await setStatus(child.id, 'open');
  await setStatus(child.id, 'done');
  expect((await runsOf(parent.id)).map((run) => run.kind)).toEqual(['plan', 'reply', 'plan-check']);
});
