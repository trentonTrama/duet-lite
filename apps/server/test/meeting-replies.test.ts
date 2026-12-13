// Agents answering in a meeting's conversations, and compact and fresh on their session on the meeting. With a
// scripted CLI: never a real, billed run.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Conversation, Run } from '@duet-lite/contract/types';
import { FRESH_START } from '../src/modules/runs/task-context.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db } = await runnerDatabase();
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
const post = <T>(url: string, payload: object, status = 201) =>
  call<T>({ method: 'POST', url, payload }, status);
const send = (conversationId: number, body: string) =>
  post(`/api/conversations/${String(conversationId)}/messages`, { body, kind: 'message' });
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
};
const lastMessage = (conversationId: number) =>
  db.message.findFirst({ where: { conversationId }, orderBy: { id: 'desc' } });

async function answer(index: number, text: string, sessionId: string) {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: sessionId });
  cli.runs[index]?.write({ type: 'result', result: text, is_error: false, session_id: sessionId });
  cli.runs[index]?.exit(0);
  await runner.idle();
}

const at = new Date('2027-04-06T14:00:00Z');
const meeting = await db.meeting.create({
  data: { title: 'Garden club', startsAt: at, endsAt: new Date(+at + 3_600_000) },
});
const meetingUrl = `/api/meetings/${String(meeting.id)}`;

test('the user’s message in a meeting’s conversation is answered there, in the meeting’s session', async () => {
  const first = cli.runs.length;
  const conversation = await post<Conversation>(`${meetingUrl}/conversations`, {
    title: 'Questions',
    body: 'What did we decide about the shed?',
  });
  const [run] = await db.run.findMany({ where: { conversationId: conversation.id } });
  expect(run).toMatchObject({ kind: 'reply', meetingId: meeting.id, taskId: null });

  await cli.started(first + 1);
  expect(flag(first, '-p')).toBe('What did we decide about the shed?');
  expect(flag(first, '--resume')).toBeUndefined();
  const system = flag(first, '--append-system-prompt') ?? '';
  expect(system).toContain('## Meeting: Garden club');
  expect(system).toContain('quote the supporting lines');
  await answer(first, 'To paint it green.', 'sess-garden');
  expect(await lastMessage(conversation.id)).toMatchObject({
    author: 'agent',
    runId: run?.id,
    body: 'To paint it green.',
  });
  // Its answer starts nothing: only the user's messages get answers.
  expect(await db.run.count({ where: { conversationId: conversation.id } })).toBe(1);

  await send(conversation.id, 'Who is buying the paint?');
  await cli.started(first + 2);
  expect(flag(first + 1, '--resume')).toBe('sess-garden');
  await answer(first + 1, 'Sam.', 'sess-garden');
});

test('compact and fresh work on the meeting’s session, and a fresh one starts from its handoff', async () => {
  const first = cli.runs.length;
  const compact = await post<Run>(`${meetingUrl}/runs`, { kind: 'compact' });
  expect(compact).toMatchObject({ kind: 'compact', meetingId: meeting.id });
  await cli.started(first + 1);
  expect(flag(first, '-p')).toBe('/compact');
  expect(flag(first, '--resume')).toBe('sess-garden');
  await answer(first, '', 'sess-garden');

  const fresh = await post<Run>(`${meetingUrl}/runs`, { kind: 'fresh' });
  await answer(first + 1, 'We picked green paint; Sam buys it.', 'sess-garden');
  expect(await lastMessage(fresh.conversationId ?? 0)).toMatchObject({
    kind: 'status',
    body: `${FRESH_START}\n\nWe picked green paint; Sam buys it.`,
  });

  const conversation = await db.conversation.findFirstOrThrow({ where: { meetingId: meeting.id } });
  await send(conversation.id, 'Remind me what we picked?');
  await cli.started(first + 3);
  expect(flag(first + 2, '--resume')).toBeUndefined();
  expect(flag(first + 2, '-p')).toContain('We picked green paint; Sam buys it.');
  expect(flag(first + 2, '-p')).toContain('Remind me what we picked?');
  await answer(first + 2, 'Green.', 'sess-garden-2');
});

test('compact needs a session on the meeting', async () => {
  const quiet = await db.meeting.create({ data: { title: 'Quiet', startsAt: at } });
  await post(`/api/meetings/${String(quiet.id)}/runs`, { kind: 'compact' }, 400);
});

test('deleting a meeting stops its runs first', async () => {
  const doomed = await db.meeting.create({ data: { title: 'Cancelled picnic', startsAt: at } });
  const first = cli.runs.length;
  const run = await post<Run>(`/api/meetings/${String(doomed.id)}/runs`, { kind: 'prep' });
  await cli.started(first + 1);
  await call({ method: 'DELETE', url: `/api/meetings/${String(doomed.id)}` }, 204);
  expect(cli.runs[first]?.isStopped).toBe(true);
  expect(await db.run.findUnique({ where: { id: run.id } })).toBeNull();
});
