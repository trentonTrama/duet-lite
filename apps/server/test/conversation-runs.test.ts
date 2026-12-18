// Agents answering in a conversation that stands alone: one session each, what the others said in front of a new
// message, and compact and fresh on those sessions. With a scripted CLI: never a real, billed run.
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test, vi } from 'vitest';
import type { Agent, Conversation, Message, Run, Task } from '@duet-lite/contract/types';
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
const send = (conversationId: number, body: string, kind = 'message') =>
  post<Message>(`/api/conversations/${conversationId}/messages`, { body, kind });
const runsIn = (conversationId: number) =>
  db.run.findMany({ where: { conversationId }, orderBy: { id: 'asc' } });
const lastMessage = (conversationId: number) =>
  db.message.findFirst({ where: { conversationId }, orderBy: { id: 'desc' } });
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
};

/** Ends the CLI start at `index` with this answer, and waits until it has been saved. */
async function answer(index: number, text: string, sessionId: string, idle = true) {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: sessionId });
  cli.runs[index]?.write({ type: 'result', result: text, is_error: false, session_id: sessionId });
  cli.runs[index]?.exit(0);
  if (idle) await runner.idle();
}

const scout = await post<Agent>('/api/agents', {
  handle: 'scout',
  name: 'Scout',
  instructions: 'Look things up, and give your sources.',
});
const editor = await post<Agent>('/api/agents', { handle: 'editor', name: 'Editor' });

test('the first agent answers, in a session of its own, told who it is and what the conversation is about', async () => {
  const at = cli.runs.length;
  const tagged = await db.task.create({
    data: { title: 'Book the offsite', cwd: config.defaultCwd },
  });
  const conversation = await post<Conversation>('/api/conversations', {
    title: 'Team offsite',
    agentIds: [scout.id, editor.id],
    tags: [{ resource: 'task', resourceId: tagged.id, section: null, quote: null }],
    body: 'Find three lake venues for 20 people.',
  });
  const [run] = await runsIn(conversation.id);
  expect(run).toMatchObject({ agentId: scout.id, kind: 'reply', taskId: null, trigger: 'user' });

  await cli.started(at + 1);
  expect(flag(at, '-p')).toBe('Find three lake venues for 20 people.');
  expect(flag(at, '--resume')).toBeUndefined();
  const system = flag(at, '--append-system-prompt') ?? '';
  expect(system).toContain(
    'you are Scout (@scout) in it. The other agents in it: @editor (Editor).',
  );
  expect(system).toContain('Look things up, and give your sources.');
  expect(system).toContain(`- task /api/tasks/${String(tagged.id)}`);
  expect(system).toContain(`"conversationId": ${String(conversation.id)}`);
  const folder = path.join(config.dataFolder, 'conversations', String(conversation.id));
  expect(system).toContain(`documents folder: ${folder}`);
  expect(cli.runs[at]?.options.cwd).toBe(config.defaultCwd);
  // The runner's drafts-only layers, as for every run.
  expect(flag(at, '--settings')).toContain('drafts-only');

  await answer(at, 'Lakeside Lodge, Pine Point and Birch Bay.', 'sess-scout');
  expect(await lastMessage(conversation.id)).toMatchObject({
    author: 'agent',
    agentId: scout.id,
    runId: run?.id,
    kind: 'message',
    body: 'Lakeside Lodge, Pine Point and Birch Bay.',
  });
  // Its answer starts nothing: only the user's messages get answers.
  expect(await runsIn(conversation.id)).toHaveLength(1);
});

test('a mentioned agent answers, and hears what was said since it last did', async () => {
  const at = cli.runs.length;
  const conversation = await post<Conversation>('/api/conversations', {
    title: 'Invites',
    agentIds: [scout.id, editor.id],
    body: 'Which date works for the venue?',
  });
  await answer(at, 'The 14th.', 'sess-scout-2');
  await send(conversation.id, 'Remember the budget is tight.', 'note');
  expect(await runsIn(conversation.id)).toHaveLength(1);

  await send(conversation.id, '@editor draft the invite.');
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toBe(
    [
      '## Since you last answered',
      "What was said in this conversation before this message, which you haven't seen:",
      '',
      '**Me:** Which date works for the venue?',
      '',
      '**@scout:** The 14th.',
      '',
      '**Me (a note):** Remember the budget is tight.',
      '',
      '## New message',
      '',
      '@editor draft the invite.',
    ].join('\n'),
  );
  await answer(at + 1, 'Draft: join us on the 14th.', 'sess-editor');

  // Back to the first agent: its own session, and only what it hasn't seen.
  await send(conversation.id, 'Thanks. Anything else to book?');
  await cli.started(at + 3);
  expect(flag(at + 2, '--resume')).toBe('sess-scout-2');
  expect(flag(at + 2, '-p')).toContain('**Me:** @editor draft the invite.');
  expect(flag(at + 2, '-p')).toContain('**@editor:** Draft: join us on the 14th.');
  expect(flag(at + 2, '-p')).not.toContain('Which date works');
  await answer(at + 2, 'A bus.', 'sess-scout-2');
});

test('compact and fresh work on each agent’s session, and a fresh one starts from its handoff', async () => {
  const conversation = await post<Conversation>('/api/conversations', { title: 'Quiet' });
  const url = `/api/conversations/${String(conversation.id)}/runs`;
  await post(url, { kind: 'compact' }, 400);

  const at = cli.runs.length;
  await send(conversation.id, 'Plan the agenda.');
  await answer(at, 'Agenda drafted.', 'sess-claude');

  const compact = await post<Run>(url, { kind: 'compact' });
  expect(compact).toMatchObject({ kind: 'compact', conversationId: conversation.id });
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toBe('/compact');
  expect(flag(at + 1, '--resume')).toBe('sess-claude');
  cli.runs[at + 1]?.write({
    type: 'system',
    subtype: 'compact_boundary',
    compact_metadata: { pre_tokens: 50_000, post_tokens: 8_000 },
  });
  await answer(at + 1, '', 'sess-claude');
  expect((await lastMessage(conversation.id))?.body).toBe(
    'Compacted the conversation: 50.0k → 8.0k tokens. Same session, older turns are now a summary.',
  );

  await post<Run>(url, { kind: 'fresh' });
  await answer(at + 2, 'We drafted the agenda.', 'sess-claude');
  expect((await lastMessage(conversation.id))?.body).toBe(
    `${FRESH_START}\n\nWe drafted the agenda.`,
  );
  await send(conversation.id, 'Add a lunch break.');
  await cli.started(at + 4);
  expect(flag(at + 3, '--resume')).toBeUndefined();
  expect(flag(at + 3, '-p')).toBe(
    '## Handoff from the previous session\n\nWe drafted the agenda.\n\n## New message\n\nAdd a lunch break.',
  );
  await answer(at + 3, 'Added.', 'sess-claude-2');
});

test('a task’s conversation is the task’s to run, and deleting a conversation stops its runs', async () => {
  const conversation = await post<Conversation>('/api/conversations', { title: 'Short-lived' });
  const at = cli.runs.length;
  await send(conversation.id, 'Start something long.');
  await cli.started(at + 1);
  const [run] = await runsIn(conversation.id);
  await call({ method: 'DELETE', url: `/api/conversations/${String(conversation.id)}` }, 204);
  expect(cli.runs[at]?.isStopped).toBe(true);
  // Stopped before its record went with the conversation, so it isn't left running on nothing.
  expect(await db.run.findUnique({ where: { id: run?.id ?? 0 } })).toBeNull();

  const task = await db.task.create({ data: { title: 'Venue', cwd: config.defaultCwd } });
  const own = await db.conversation.create({ data: { taskId: task.id } });
  await post(`/api/conversations/${String(own.id)}/runs`, { kind: 'compact' }, 400);
});

test('a TODO an agent adds is the conversation’s, and what it missed before a compact still reaches it', async () => {
  const at = cli.runs.length;
  const { id } = await post<Conversation>('/api/conversations', {
    title: 'Garden',
    agentIds: [scout.id, editor.id],
    body: 'Which plants?',
  });
  await cli.started(at + 1);
  const token = cli.runs[at]?.options.env.DUET_RUN_TOKEN ?? '';
  const added = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { host: 'localhost:4320', authorization: `Bearer ${token}` },
    payload: { title: 'Buy seeds', conversationId: id, isClaudeEnabled: false },
  });
  expect(added.statusCode, added.body).toBe(201);
  const listed = await call<Task[]>({
    method: 'GET',
    url: `/api/conversations/${String(id)}/tasks`,
  });
  expect(listed.map((task) => task.title)).toEqual(['Buy seeds']);
  await answer(at, 'Tomatoes. Added a TODO to buy seeds.', 'sess-g-scout');

  await send(id, '@editor write a shopping list.');
  await answer(at + 1, 'Seeds, soil.', 'sess-g-editor');
  // Both agents' sessions, in the conversation's order.
  await post(`/api/conversations/${String(id)}/runs`, { kind: 'compact' });
  await answer(at + 2, '', 'sess-g-scout', false);
  await answer(at + 3, '', 'sess-g-editor');
  await send(id, 'Anything else?');
  await cli.started(at + 5);
  expect(flag(at + 4, '--resume')).toBe('sess-g-scout');
  expect(flag(at + 4, '-p')).toContain('**@editor:** Seeds, soil.');
  await answer(at + 4, 'Gloves.', 'sess-g-scout');
});

/** The start at or after `from` that's naming a conversation: one quick call, not an agent's run. */
async function namingStart(from: number) {
  await cli.started(from + 2);
  const index = cli.runs.findIndex((_, i) => i >= from && flag(i, '--model') === 'haiku');
  expect(index).toBeGreaterThanOrEqual(from);
  return index;
}

test('a conversation started without a title is named from the user’s first message', async () => {
  const at = cli.runs.length;
  const conversation = await post<Conversation>('/api/conversations', {
    agentIds: [scout.id],
    body: 'Where should we hold the offsite?',
  });
  expect(conversation.title).toBeNull();
  const naming = await namingStart(at);
  const reply = naming === at ? at + 1 : at;
  expect(flag(naming, '-p')).toContain('Write a short title for this conversation');
  expect(flag(naming, '-p')).toContain('Where should we hold the offsite?');
  // No tools and no session, but the drafts-only layers, as for every call to Claude.
  expect(flag(naming, '--tools')).toBe('');
  expect(flag(naming, '--settings')).toContain('drafts-only');
  expect(cli.runs[naming]?.options.env.DUET_RUN_TOKEN).toBeUndefined();

  events.sent.splice(0);
  await answer(naming, 'Choose the offsite venue', 'unused', false);
  await vi.waitFor(async () => {
    const named = await db.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(named.title).toBe('Choose the offsite venue');
    // The app hears of the title just after it's saved, so this waits for it too.
    expect(events.sent).toContainEqual(
      expect.objectContaining({ resource: 'conversation', change: 'updated', id: conversation.id }),
    );
  });
  await answer(reply, 'By the lake.', 'sess-named');

  // Named once: the next message starts only the agent's run.
  const next = cli.runs.length;
  await send(conversation.id, 'How far is it?');
  await answer(next, 'An hour.', 'sess-named');
  expect(cli.runs).toHaveLength(next + 1);
});

test('a title the user gives while Claude names the conversation stays', async () => {
  const at = cli.runs.length;
  const conversation = await post<Conversation>('/api/conversations', {
    agentIds: [scout.id],
    body: 'Plan the picnic.',
  });
  const naming = await namingStart(at);
  await call({
    method: 'PATCH',
    url: `/api/conversations/${String(conversation.id)}`,
    payload: { title: 'Picnic' },
  });
  await answer(naming, 'Organize a summer picnic', 'unused', false);
  await answer(naming === at ? at + 1 : at, 'Saturday?', 'sess-picnic');
  const kept = await db.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
  expect(kept.title).toBe('Picnic');
});

test('a conversation in a project gives its agents the project’s brief', async () => {
  const project = await db.project.create({
    data: { key: 'OFF', title: 'Team offsite', brief: 'Two days in March. Sam decides.' },
  });
  const at = cli.runs.length;
  await post<Conversation>('/api/conversations', {
    title: 'Venues',
    projectId: project.id,
    agentIds: [scout.id],
    body: 'Any ideas?',
  });
  await cli.started(at + 1);
  const system = flag(at, '--append-system-prompt') ?? '';
  expect(system).toContain('## Project OFF: Team offsite');
  expect(system).toContain('### Project brief\nTwo days in March. Sam decides.');
  await answer(at, 'A few.', 'sess-brief');
});

test('an agent gets its own instructions in a task’s conversation too', async () => {
  const task = await db.task.create({ data: { title: 'Plan the move', cwd: config.defaultCwd } });
  const own = await db.conversation.create({
    data: { taskId: task.id, agents: { create: { agentId: scout.id, position: 0 } } },
  });
  const at = cli.runs.length;
  await send(own.id, 'Find movers.');
  await cli.started(at + 1);
  const system = flag(at, '--append-system-prompt') ?? '';
  expect(system).toContain('## Your instructions');
  expect(system).toContain('Look things up, and give your sources.');
  // Before the policy, which always wins.
  expect(system.indexOf('Look things up')).toBeLessThan(system.indexOf('drafts'));
  // The task's own conversation is named by the task: no naming call.
  await answer(at, 'Three quotes.', 'sess-move');
  expect(cli.runs).toHaveLength(at + 1);
});

test('the user’s instructions for conversations come after the built-in prompts and before the policy', async () => {
  await db.settings.upsert({
    where: { id: 1 },
    create: { conversationInstructions: 'Answer in British English.' },
    update: { conversationInstructions: 'Answer in British English.' },
  });
  const at = cli.runs.length;
  await post<Conversation>('/api/conversations', {
    title: 'Spelling',
    agentIds: [scout.id],
    body: 'Colour or color?',
  });
  await cli.started(at + 1);
  const system = flag(at, '--append-system-prompt') ?? '';
  const mine = system.indexOf('Answer in British English.');
  expect(mine).toBeGreaterThan(system.indexOf('Look things up'));
  expect(mine).toBeLessThan(system.indexOf('drafts only'));
  await answer(at, 'Colour.', 'sess-spelling');
  await db.settings.update({ where: { id: 1 }, data: { conversationInstructions: '' } });
});
