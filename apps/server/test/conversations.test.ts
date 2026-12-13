// Conversations: standing alone or on a task or a meeting, with their agents, unread and archived.
import { describe, expect, test } from 'vitest';
import type { Conversation } from '@duet-lite/contract/types';
import { zConversation } from '@duet-lite/contract/zod';
import { expectError, seededApi } from './api.ts';

const { db, tokens, events, call } = await seededApi();

const read = (response: { json: () => unknown }) => zConversation.parse(response.json());
const readAll = (response: { json: () => unknown }) =>
  (response.json() as unknown[]).map((item) => zConversation.parse(item));

async function start(body: object, url = '/api/conversations'): Promise<Conversation> {
  const response = await call({ method: 'POST', url, payload: body });
  expect(response.statusCode).toBe(201);
  return read(response);
}

describe('listing', () => {
  test('lists every conversation, latest message first', async () => {
    const response = await call({ method: 'GET', url: '/api/conversations', as: 'anyone' });
    expect(response.statusCode).toBe(200);
    const listed = readAll(response);
    const times = listed.map(({ lastMessageAt }) => lastMessageAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(listed.find(({ id }) => id === 5)).toMatchObject({
      agentIds: [1, 2],
      isUnread: true,
      snippet: 'I added a task to find venues.',
    });
  });

  test('lists only the archived ones, or only the others', async () => {
    const { id } = await start({ title: 'Old ideas' });
    await call({ method: 'PATCH', url: `/api/conversations/${id}`, payload: { isArchived: true } });
    const archived = readAll(
      await call({ method: 'GET', url: '/api/conversations?isArchived=true' }),
    );
    const others = readAll(
      await call({ method: 'GET', url: '/api/conversations?isArchived=false' }),
    );
    expect(archived.map((conversation) => conversation.id)).toContain(id);
    expect(others.map((conversation) => conversation.id)).not.toContain(id);
  });

  test("lists a task's, a meeting's and a project's", async () => {
    const ids = async (url: string) =>
      readAll(await call({ method: 'GET', url })).map(({ id }) => id);
    expect(await ids('/api/tasks/12/conversations')).toEqual([2, 1]);
    expect(await ids('/api/meetings/1/conversations')).toEqual([4]);
    expect(await ids('/api/projects/3/conversations')).toEqual(expect.arrayContaining([4, 2, 1]));
  });

  test("answers 404 for a task, meeting or project that isn't there", async () => {
    for (const url of [
      '/api/tasks/999/conversations',
      '/api/meetings/999/conversations',
      '/api/projects/999/conversations',
      '/api/conversations/999',
    ]) {
      expectError(await call({ method: 'GET', url }), 404, 'not_found');
    }
  });
});

describe('starting one', () => {
  test('stands alone, with Claude, and starts with the user’s message', async () => {
    events.take();
    const started = await start({ title: 'Plan a picnic', body: 'Where should we go?' });
    expect(started).toMatchObject({
      projectId: null,
      taskId: null,
      meetingId: null,
      title: 'Plan a picnic',
      agentIds: [1],
      isUnread: false,
      snippet: 'Where should we go?',
    });
    const messages = await db.message.findMany({ where: { conversationId: started.id } });
    expect(messages).toMatchObject([
      { author: 'user', agentId: null, runId: null, kind: 'message' },
    ]);
    expect(events.take()).toMatchObject([
      { change: 'created', resource: 'conversation', id: started.id, conversationId: started.id },
      { change: 'created', resource: 'message', id: messages[0]?.id, conversationId: started.id },
      // Claude answers it (conversation-runs.test.ts runs it).
      { type: 'run', run: { kind: 'reply', agentId: 1, conversationId: started.id } },
    ]);
  });

  test('keeps the agents in the order given, each once', async () => {
    expect((await start({ agentIds: [2, 1, 2] })).agentIds).toEqual([2, 1]);
  });

  test('refuses agents or a project that aren’t there, no agents, or a blank message', async () => {
    for (const body of [
      { agentIds: [1, 999] },
      { agentIds: [] },
      { projectId: 999 },
      { body: '  ' },
    ]) {
      const response = await call({ method: 'POST', url: '/api/conversations', payload: body });
      expectError(response, 400, 'bad_request');
    }
  });

  test('only the app can start a standalone one', async () => {
    const response = await call({
      method: 'POST',
      url: '/api/conversations',
      payload: {},
      as: 'anyone',
    });
    expectError(response, 403, 'forbidden');
  });

  test('on a task, it belongs to the task and its project', async () => {
    const started = await start({ body: 'Can we keep it short?' }, '/api/tasks/12/conversations');
    expect(started).toMatchObject({ taskId: 12, meetingId: null, projectId: 3 });
    const response = await call({
      method: 'POST',
      url: '/api/tasks/999/conversations',
      payload: {},
    });
    expectError(response, 404, 'not_found');
  });

  test('on a meeting, it belongs to the meeting', async () => {
    const started = await start({}, '/api/meetings/1/conversations');
    expect(started).toMatchObject({ taskId: null, meetingId: 1, snippet: null });
  });

  test('a run starts one only on its own work, writing as its agent', async () => {
    const run = await db.run.findFirstOrThrow({ where: { taskId: 12 }, orderBy: { id: 'asc' } });
    const token = tokens.startRun(run.id);
    const response = await call({
      method: 'POST',
      url: '/api/tasks/12/conversations',
      payload: { body: 'I have a question about the dates.' },
      as: { run: token },
    });
    expect(response.statusCode).toBe(201);
    const started = read(response);
    // The user hasn't seen what an agent wrote.
    expect(started.isUnread).toBe(true);
    const [message] = await db.message.findMany({ where: { conversationId: started.id } });
    expect(message).toMatchObject({ author: 'agent', agentId: run.agentId, runId: run.id });

    for (const url of ['/api/tasks/15/conversations', '/api/meetings/1/conversations']) {
      const elsewhere = await call({ method: 'POST', url, payload: {}, as: { run: token } });
      expectError(elsewhere, 403, 'forbidden');
    }
    tokens.endRun(run.id);
  });
});

describe('changing one', () => {
  test('marks it read or unread, and archives it', async () => {
    const url = '/api/conversations/5';
    events.take();
    expect(read(await call({ method: 'PATCH', url, payload: { isUnread: false } })).isUnread).toBe(
      false,
    );
    const changed = read(await call({ method: 'PATCH', url, payload: { isUnread: true } }));
    expect(changed.isUnread).toBe(true);
    expect(events.take()).toMatchObject([
      { change: 'updated', resource: 'conversation', id: 5 },
      { change: 'updated', resource: 'conversation', id: 5 },
    ]);
  });

  test('replaces its agents and tags, and keeps what wasn’t sent', async () => {
    const { id } = await start({ title: 'Venues', agentIds: [1] });
    const tags = [{ resource: 'task', resourceId: 12, section: null, quote: null }];
    const changed = read(
      await call({
        method: 'PATCH',
        url: `/api/conversations/${id}`,
        payload: { agentIds: [2, 1], tags },
      }),
    );
    expect(changed).toMatchObject({ title: 'Venues', agentIds: [2, 1], tags });
  });

  test('refuses agents that aren’t there, and other callers', async () => {
    const url = '/api/conversations/5';
    expectError(
      await call({ method: 'PATCH', url, payload: { agentIds: [999] } }),
      400,
      'bad_request',
    );
    const response = await call({ method: 'PATCH', url, payload: { title: 'x' }, as: 'anyone' });
    expectError(response, 403, 'forbidden');
    const missing = await call({ method: 'PATCH', url: '/api/conversations/999', payload: {} });
    expectError(missing, 404, 'not_found');
  });
});

describe('deleting one', () => {
  test('deletes its messages and its own runs, and keeps tasks and runs that belong elsewhere', async () => {
    const { id } = await start({ body: 'Make a list of venues.' });
    const task = await db.task.create({
      data: { title: 'Call venues', cwd: '/work', conversationId: id },
    });
    const own = await db.run.create({
      data: { agentId: 1, kind: 'conversation', conversationId: id },
    });
    const shared = await db.run.create({
      data: { agentId: 1, kind: 'conversation', conversationId: id, taskId: task.id },
    });
    events.take();

    const response = await call({ method: 'DELETE', url: `/api/conversations/${id}` });
    expect(response.statusCode).toBe(204);
    const sent = events.take();
    expect(sent.at(-1)).toMatchObject({ change: 'deleted', resource: 'conversation', id });
    // Its runs stop first, so none goes on working in something that's gone: the answer to its message, and both
    // made here.
    const stopped = { type: 'run', run: { status: 'stopped' } };
    expect(sent.slice(0, -1)).toMatchObject([stopped, stopped, stopped]);
    expect(await db.message.count({ where: { conversationId: id } })).toBe(0);
    expect(await db.task.findUnique({ where: { id: task.id } })).toMatchObject({
      conversationId: null,
    });
    expect(await db.run.findUnique({ where: { id: own.id } })).toBeNull();
    expect(await db.run.findUnique({ where: { id: shared.id } })).toMatchObject({
      conversationId: null,
    });
    expectError(await call({ method: 'GET', url: `/api/conversations/${id}` }), 404, 'not_found');
  });

  test("answers 404 for one that isn't there, and only the app may delete", async () => {
    expectError(await call({ method: 'DELETE', url: '/api/conversations/999' }), 404, 'not_found');
    const response = await call({ method: 'DELETE', url: '/api/conversations/5', as: 'anyone' });
    expectError(response, 403, 'forbidden');
  });
});

test('hides the conversations of a deleted task, which go with it', async () => {
  const task = await db.task.create({ data: { title: 'Book a bus', cwd: '/work' } });
  const { id } = await start({}, `/api/tasks/${task.id}/conversations`);
  await db.task.update({ where: { id: task.id }, data: { deletedAt: new Date() } });
  const listed = readAll(await call({ method: 'GET', url: '/api/conversations' }));
  expect(listed.map((conversation) => conversation.id)).not.toContain(id);
  expectError(await call({ method: 'GET', url: `/api/conversations/${id}` }), 404, 'not_found');
});

test('a conversation a run starts with no message has nothing unread', async () => {
  const run = await db.run.findFirstOrThrow({ where: { taskId: 12 }, orderBy: { id: 'asc' } });
  const token = tokens.startRun(run.id);
  const response = await call({
    method: 'POST',
    url: '/api/tasks/12/conversations',
    payload: {},
    as: { run: token },
  });
  tokens.endRun(run.id);
  expect(read(response)).toMatchObject({ isUnread: false, snippet: null });
});
