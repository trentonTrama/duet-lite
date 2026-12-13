// The runs that tidy a task's session or run a saved prompt: compact, fresh, the quiet plan check, and prompt.
// With a scripted CLI: never a real, billed run.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Run, Task } from '@duet-lite/contract/types';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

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
const startRun = (taskId: number, payload: object, status = 201) =>
  call<Run>({ method: 'POST', url: `/api/tasks/${taskId}/runs`, payload }, status);
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args[args.indexOf(name) + 1];
};
const lastMessage = async (conversationId: number | null) =>
  db.message.findFirst({ where: { conversationId: conversationId ?? 0 }, orderBy: { id: 'desc' } });

/** Ends the run at `index` with these events, then this answer, and waits until it's saved. */
async function answer(
  index: number,
  text: string,
  extra: object[] = [],
  isError = false,
  wait = true,
) {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: 'sess-1' });
  for (const event of extra) cli.runs[index]?.write(event);
  cli.runs[index]?.write({ type: 'result', result: text, is_error: isError, session_id: 'sess-1' });
  cli.runs[index]?.exit(isError ? 1 : 0);
  if (wait) await runner.idle();
}

/** A TODO Claude has planned, so it has a session. */
async function planned(title: string) {
  const at = cli.runs.length;
  const task = await call<Task>(
    { method: 'POST', url: '/api/tasks', payload: { title, cwd: folder } },
    201,
  );
  await answer(at, 'Planned.');
  return task;
}

test('compact and fresh need a session, and say what they did in the conversation', async () => {
  const off = await call<Task>(
    {
      method: 'POST',
      url: '/api/tasks',
      payload: { title: 'Quiet', cwd: folder, isClaudeEnabled: false },
    },
    201,
  );
  await db.task.update({ where: { id: off.id }, data: { isClaudeEnabled: true } });
  await startRun(off.id, { kind: 'compact' }, 400);
  await startRun(off.id, { kind: 'fresh' }, 400);

  const task = await planned('Book flights');
  const at = cli.runs.length;
  const compact = await startRun(task.id, { kind: 'compact' });
  await cli.started(at + 1);
  expect(flag(at, '-p')).toBe('/compact');
  expect(flag(at, '--resume')).toBe('sess-1');
  const boundary = {
    type: 'system',
    subtype: 'compact_boundary',
    compact_metadata: { pre_tokens: 48200, post_tokens: 5100 },
  };
  await answer(at, '', [boundary]);
  expect(await lastMessage(compact.conversationId)).toMatchObject({
    kind: 'status',
    runId: compact.id,
    body: 'Compacted the conversation: 48.2k → 5.1k tokens. Same session, older turns are now a summary.',
  });

  const fresh = await startRun(task.id, { kind: 'fresh' });
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toContain('Write a handoff summary for that session.');
  await answer(at + 1, 'Flights: two options held.');
  // The next message starts a new session, from the handoff.
  await call(
    {
      method: 'POST',
      url: `/api/conversations/${fresh.conversationId ?? 0}/messages`,
      payload: { body: 'Book the morning one.' },
    },
    201,
  );
  await cli.started(at + 3);
  expect(cli.runs[at + 2]?.options.args).not.toContain('--resume');
  expect(flag(at + 2, '-p')).toContain(
    '## Handoff from the previous session\n\nFlights: two options held.\n\n## New message\n\nBook the morning one.',
  );
  await answer(at + 2, 'Booked.');
});

test('a saved prompt shows as the user’s message and is answered in the task’s session', async () => {
  const task = await planned('Weekly report');
  const saved = await db.prompt.create({
    data: {
      title: 'Summarize',
      icon: '📝',
      place: 'task',
      instructions: 'Sum up where this stands.',
    },
  });
  const elsewhere = await db.prompt.create({ data: { title: 'New digest', place: 'new-task' } });
  await startRun(task.id, { kind: 'prompt', promptId: elsewhere.id }, 400);
  await startRun(task.id, { kind: 'prompt', promptId: 999 }, 400);

  const at = cli.runs.length;
  const run = await startRun(task.id, {
    kind: 'prompt',
    promptId: saved.id,
    instructions: 'In 3 lines.',
  });
  expect(await lastMessage(run.conversationId)).toMatchObject({
    author: 'user',
    body: '**📝 Summarize**\n\nSum up where this stands.\n\nIn 3 lines.',
  });
  await cli.started(at + 1);
  expect(flag(at, '-p')).toBe('Sum up where this stands.\n\nIn 3 lines.');
  expect(flag(at, '--resume')).toBe('sess-1');
  await answer(at, 'On track.');
  expect(await lastMessage(run.conversationId)).toMatchObject({
    author: 'agent',
    body: 'On track.',
  });
  // Only that one run: its message isn't answered again.
  expect(await db.run.count({ where: { taskId: task.id } })).toBe(2);
});

test('a reply on a TODO with a plan it didn’t touch gets a quiet plan check, which posts nothing', async () => {
  const task = await planned('Plan the party');
  await db.planStep.create({ data: { taskId: task.id, title: 'Pick a date' } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const [plan] = await db.run.findMany({ where: { taskId: task.id } });
  const at = cli.runs.length;
  await call(
    {
      method: 'POST',
      url: `/api/conversations/${plan?.conversationId ?? 0}/messages`,
      payload: { body: 'Saturday works.' },
    },
    201,
  );
  // Not waiting until the runner is idle: the check it starts waits for this test.
  await answer(at, 'Noted.', [], false, false);
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toContain('[Plan check from duet-lite, not a message from the user]');
  await answer(at + 1, 'No change');
  const runs = await db.run.findMany({ where: { taskId: task.id }, orderBy: { id: 'asc' } });
  expect(runs.map((run) => [run.kind, run.trigger])).toEqual([
    ['plan', 'user'],
    ['reply', 'user'],
    ['plan-check', 'system'],
  ]);
  expect((await lastMessage(plan?.conversationId ?? 0))?.body).toBe('Noted.');
});
