// Claude's runs on a task: adding a TODO plans it, the user's messages in its conversations are answered in the
// task's session, and Claude's answers come back as its messages. With a scripted CLI: never a real, billed run.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Conversation, Message, Run, Task } from '@duet-lite/contract/types';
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
  return (status === 204 ? undefined : response.json()) as T;
}
const addTask = (payload: object) =>
  call<Task>({ method: 'POST', url: '/api/tasks', payload: { cwd: folder, ...payload } }, 201);
const send = (conversationId: number, payload: object) =>
  call<Message>(
    { method: 'POST', url: `/api/conversations/${conversationId}/messages`, payload },
    201,
  );
const messagesIn = (conversationId: number) =>
  db.message.findMany({ where: { conversationId }, orderBy: { id: 'asc' } });
const runsOf = (taskId: number) => db.run.findMany({ where: { taskId }, orderBy: { id: 'asc' } });

/** The flag's value in a start of the CLI. */
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args[args.indexOf(name) + 1];
};

/** Ends the next run with this answer, and waits until it has been saved. */
async function answer(index: number, text: string, sessionId = 'sess-1') {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: sessionId });
  cli.runs[index]?.write({ type: 'result', result: text, is_error: false, session_id: sessionId });
  cli.runs[index]?.exit(0);
  await runner.idle();
}

test('adding a TODO plans it, in a conversation of its own, and Claude’s answer is its message', async () => {
  const task = await addTask({ title: 'Book the offsite venue', description: 'For 20 people.' });
  const [run] = await runsOf(task.id);
  expect(run).toMatchObject({ kind: 'plan', trigger: 'user' });
  expect(run?.conversationId).toEqual(expect.any(Number));

  await cli.started(1);
  // The description too: it's where the app puts the user's guidance for an action item's TODO.
  expect(flag(0, '-p')).toContain(
    `TODO #${task.id} on my list: Book the offsite venue\n\nFor 20 people.`,
  );
  expect(flag(0, '-p')).toContain('This is something I need to get done.');
  expect(flag(0, '--append-system-prompt')).toContain(`about TODO #${task.id} on the user's list`);
  expect(flag(0, '--add-dir')).toBe(`${folder}/tasks/${task.id}`);
  expect(cli.runs[0]?.options.args).not.toContain('--resume');

  await answer(0, 'Found three venues.\n@@ Venue shortlist\nThe lake house fits 20.');
  const conversationId = run?.conversationId ?? 0;
  expect(await messagesIn(conversationId)).toEqual([
    expect.objectContaining({
      author: 'agent',
      agentId: run?.agentId,
      runId: run?.id,
      body: 'Found three venues.',
    }),
  ]);
  // Its second thread is a conversation of the task's, with the title Claude gave it.
  const thread = await db.conversation.findFirstOrThrow({ where: { title: 'Venue shortlist' } });
  expect(thread.taskId).toBe(task.id);
  expect(thread.lastReadAt.getTime()).toBeLessThan(thread.lastMessageAt.getTime());
  expect((await messagesIn(thread.id))[0]?.body).toBe('The lake house fits 20.');
});

test('the user’s message is answered in the task’s session, and in a thread as a reply there', async () => {
  const before = cli.runs.length;
  const task = await addTask({ title: 'Order team t-shirts' });
  await answer(before, 'Planned.', 'sess-shirts');
  const [plan] = await runsOf(task.id);

  await send(plan?.conversationId ?? 0, { body: 'Sizes are in the sheet.' });
  await cli.started(before + 2);
  expect(flag(before + 1, '-p')).toBe('Sizes are in the sheet.');
  expect(flag(before + 1, '--resume')).toBe('sess-shirts');
  await answer(before + 1, 'Got them.\n@@ Not a thread\nHere.', 'sess-shirts');
  // A reply in the main conversation may still split.
  expect((await messagesIn(plan?.conversationId ?? 0)).map((m) => m.body)).toEqual([
    'Planned.',
    'Sizes are in the sheet.',
    'Got them.',
  ]);

  const thread = await call<{ id: number }>(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/conversations`,
      payload: { title: 'Colours', body: 'Navy or green?' },
    },
    201,
  );
  await cli.started(before + 3);
  expect(flag(before + 2, '-p')).toBe(
    '(This is a reply in the thread "Colours". Answer in that thread only: no @@ thread lines.)\n\nNavy or green?',
  );
  await answer(before + 2, 'Navy.\n@@ Why\nIt hides stains.', 'sess-shirts');
  expect((await messagesIn(thread.id)).at(-1)?.body).toBe('Navy.\n**Why**\nIt hides stains.');
});

test('Claude’s heading becomes its message’s title, and names a thread it opens', async () => {
  const before = cli.runs.length;
  const task = await addTask({ title: 'Order the badges' });
  const [run] = await runsOf(task.id);
  await answer(before, '# Two **printers** can do it\n\nBoth deliver by Friday.', 'sess-badges');
  const conversationId = run?.conversationId ?? 0;
  expect(await messagesIn(conversationId)).toMatchObject([
    { title: 'Two printers can do it', body: 'Both deliver by Friday.' },
  ]);
  const read = () => call<Conversation>({ url: `/api/conversations/${conversationId}` });
  expect(await read()).toMatchObject({
    title: 'Two printers can do it',
    blurb: 'Both deliver by Friday.',
    replyCount: 0,
  });
  await send(conversationId, { body: 'Take the cheaper one.' });
  await answer(before + 1, '# Ordered from the cheaper one\nThey confirm tomorrow.', 'sess-badges');
  // Its reply has its own title, and the thread keeps its name.
  expect((await messagesIn(conversationId)).map(({ title }) => title)).toEqual([
    'Two printers can do it',
    null,
    'Ordered from the cheaper one',
  ]);
  expect(await read()).toMatchObject({ title: 'Two printers can do it', replyCount: 2 });
});

test('a plan the user asks for carries their notes, and a second look says so', async () => {
  const before = cli.runs.length;
  const task = await addTask({ title: 'Plan the team dinner' });
  await answer(before, 'Planned.');
  const run = await call<Run>(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/runs`,
      payload: { kind: 'plan', instructions: 'Keep it under $800.' },
    },
    201,
  );
  expect(run).toMatchObject({
    kind: 'plan',
    status: 'queued',
    instructions: 'Keep it under $800.',
  });
  await cli.started(before + 2);
  expect(flag(before + 1, '-p')).toContain('Review this TODO again in light of the thread so far');
  expect(flag(before + 1, '-p')).toMatch(/\n\nMy notes on this:\nKeep it under \$800\.$/);
  await answer(before + 1, 'Updated.');
  await call({ method: 'POST', url: '/api/tasks/999/runs', payload: { kind: 'plan' } }, 404);
});

test('nothing runs for a task with Claude off, a note, or Claude’s own message', async () => {
  const before = cli.runs.length;
  const off = await addTask({ title: 'Renew the passport', isClaudeEnabled: false });
  expect(await runsOf(off.id)).toEqual([]);
  await call({ method: 'POST', url: `/api/tasks/${off.id}/runs`, payload: { kind: 'plan' } }, 400);

  const task = await addTask({ title: 'Send the agenda' });
  await answer(before, 'Planned.');
  const [plan] = await runsOf(task.id);
  await send(plan?.conversationId ?? 0, { body: 'Just a note to self.', kind: 'note' });
  await runner.idle();
  expect(await runsOf(task.id)).toHaveLength(1);
});

test('a failed run says why in the conversation, and deleting a task stops its run', async () => {
  const before = cli.runs.length;
  const task = await addTask({ title: 'Find a caterer' });
  await cli.started(before + 1);
  cli.runs[before]?.write({ type: 'result', result: 'Not logged in.', is_error: true });
  cli.runs[before]?.exit(1);
  await runner.idle();
  const [failed] = await runsOf(task.id);
  expect(failed?.status).toBe('failed');
  expect((await messagesIn(failed?.conversationId ?? 0))[0]).toMatchObject({
    kind: 'error',
    body: 'Not logged in.',
  });

  const doomed = await addTask({ title: 'Pick a date' });
  await cli.started(before + 2);
  await call({ method: 'DELETE', url: `/api/tasks/${doomed.id}` }, 204);
  expect(cli.runs[before + 1]?.isStopped).toBe(true);
  await eventually(async () => (await runsOf(doomed.id)).every((r) => r.status === 'stopped'));
});
