// Messages: written as whoever's token it is, and who answers them.
import { describe, expect, test } from 'vitest';
import { zConversation, zMessage } from '@duet-lite/contract/zod';
import { mentionsIn, whoAnswers } from '../src/modules/conversations/messages.service.ts';
import { expectError, seededApi } from './api.ts';

const { db, tokens, events, call } = await seededApi();

const send = (conversationId: number, payload: object, as?: Parameters<typeof call>[0]['as']) =>
  call({ method: 'POST', url: `/api/conversations/${conversationId}/messages`, payload, as });

describe('reading', () => {
  test("lists a conversation's messages, oldest first", async () => {
    const response = await call({
      method: 'GET',
      url: '/api/conversations/5/messages',
      as: 'anyone',
    });
    expect(response.statusCode).toBe(200);
    const ids = response.json<unknown[]>().map((item) => zMessage.parse(item).id);
    expect(ids).toEqual([101, 102, 103]);
    expectError(
      await call({ method: 'GET', url: '/api/conversations/999/messages' }),
      404,
      'not_found',
    );
  });

  test('reads one', async () => {
    const response = await call({ method: 'GET', url: '/api/messages/102', as: 'anyone' });
    expect(zMessage.parse(response.json())).toMatchObject({
      author: 'agent',
      agentId: 2,
      runId: 104,
    });
    expectError(await call({ method: 'GET', url: '/api/messages/999' }), 404, 'not_found');
  });
});

describe('sending', () => {
  test('the app writes as the user, whatever the body says, and has read it', async () => {
    events.take();
    // Whatever the body claims, the app's token writes as the user.
    const sent = await send(5, {
      body: '@researcher, how much do small venues cost?',
      author: 'agent',
      agentId: 2,
      runId: 104,
    });
    expect(sent.statusCode).toBe(201);
    const message = zMessage.parse(sent.json());
    expect(message).toMatchObject({
      conversationId: 5,
      author: 'user',
      agentId: null,
      runId: null,
      kind: 'message',
    });
    const conversation = zConversation.parse(
      (await call({ method: 'GET', url: '/api/conversations/5' })).json(),
    );
    expect(conversation).toMatchObject({
      isUnread: false,
      snippet: message.body,
      lastMessageAt: message.createdAt,
    });
    expect(events.take()).toMatchObject([
      { change: 'created', resource: 'message', id: message.id, conversationId: 5 },
      { change: 'updated', resource: 'conversation', id: 5, conversationId: 5 },
      // The agent it mentions answers it (conversation-runs.test.ts runs it).
      { type: 'run', run: { kind: 'reply', agentId: 2, conversationId: 5, status: 'queued' } },
    ]);
  });

  test('a run writes as its agent, only where it works, and the user hasn’t read it', async () => {
    const run = await db.run.findFirstOrThrow({ where: { taskId: 12 }, orderBy: { id: 'asc' } });
    const token = tokens.startRun(run.id);
    await call({ method: 'PATCH', url: '/api/conversations/1', payload: { isUnread: false } });

    const sent = await send(1, { body: 'Done: two dates fit.', kind: 'note' }, { run: token });
    expect(sent.statusCode).toBe(201);
    expect(zMessage.parse(sent.json())).toMatchObject({
      author: 'agent',
      agentId: run.agentId,
      runId: run.id,
      kind: 'note',
    });
    const conversation = zConversation.parse(
      (await call({ method: 'GET', url: '/api/conversations/1' })).json(),
    );
    expect(conversation.isUnread).toBe(true);

    // Conversation 5 stands alone, and conversation 4 is a meeting's: neither is this run's.
    for (const id of [5, 4])
      expectError(await send(id, { body: 'Hi' }, { run: token }), 403, 'forbidden');
    tokens.endRun(run.id);
    expectError(await send(1, { body: 'Hi' }, { run: token }), 403, 'forbidden');
  });

  test('refuses a blank message, anyone without a token, and a conversation that isn’t there', async () => {
    expectError(await send(5, { body: ' \n ' }), 400, 'bad_request');
    expectError(await send(5, { body: 'Hi' }, 'anyone'), 403, 'forbidden');
    expectError(await send(999, { body: 'Hi' }), 404, 'not_found');
  });
});

describe('deleting', () => {
  test('deletes one, and the conversation shows the one before', async () => {
    // A note, which nobody answers, so no run's events come between.
    const message = zMessage.parse((await send(2, { body: 'Ignore this.', kind: 'note' })).json());
    events.take();
    const response = await call({ method: 'DELETE', url: `/api/messages/${message.id}` });
    expect(response.statusCode).toBe(204);
    expect(events.take()).toMatchObject([
      { change: 'deleted', resource: 'message', id: message.id, taskId: 12, conversationId: 2 },
      { change: 'updated', resource: 'conversation', id: 2 },
    ]);
    const conversation = zConversation.parse(
      (await call({ method: 'GET', url: '/api/conversations/2' })).json(),
    );
    expect(conversation.snippet).not.toBe('Ignore this.');
    expectError(
      await call({ method: 'DELETE', url: `/api/messages/${message.id}` }),
      404,
      'not_found',
    );
    expectError(
      await call({ method: 'DELETE', url: '/api/messages/101', as: 'anyone' }),
      403,
      'forbidden',
    );
  });
});

describe('who answers', () => {
  test('finds handles, not email addresses or longer words', () => {
    expect(mentionsIn('@researcher and @claude, then @researcher again')).toEqual([
      'researcher',
      'claude',
    ]);
    expect(mentionsIn('mail sam@example.com or @@claude or @x')).toEqual([]);
    expect(mentionsIn('(@editor)')).toEqual(['editor']);
    expect(mentionsIn('@Researcher?')).toEqual(['researcher']);
  });

  const user = (body: string, kind = 'message') => ({
    conversationId: 5,
    author: 'user',
    kind,
    body,
  });

  test('the agents mentioned, or else the first, and only for the user’s messages', async () => {
    expect(await whoAnswers(db, user('@researcher, what worked?'))).toEqual([2]);
    expect(await whoAnswers(db, user('@claude and @researcher'))).toEqual([1, 2]);
    expect(await whoAnswers(db, user('What next?'))).toEqual([1]);
    // An agent not in the conversation isn't brought in by a mention.
    expect(await whoAnswers(db, user('@editor, shorter?'))).toEqual([1]);
    expect(await whoAnswers(db, user('Notes for later', 'note'))).toEqual([]);
    expect(await whoAnswers(db, { ...user('@claude'), author: 'agent' })).toEqual([]);
  });

  test('never a turned-off agent, and nobody when Claude is off for the task', async () => {
    await db.agent.update({ where: { id: 1 }, data: { isEnabled: false } });
    expect(await whoAnswers(db, user('Anyone?'))).toEqual([2]);
    // Asked by name, a turned-off agent doesn't answer, and nobody answers in its place.
    expect(await whoAnswers(db, user('@claude, again?'))).toEqual([]);
    await db.agent.update({ where: { id: 1 }, data: { isEnabled: true } });

    await db.task.update({ where: { id: 12 }, data: { isClaudeEnabled: false } });
    expect(await whoAnswers(db, { ...user('@claude'), conversationId: 1 })).toEqual([]);
    await db.task.update({ where: { id: 12 }, data: { isClaudeEnabled: true } });

    // A deleted task's conversations are hidden, and nobody answers in them.
    const task = await db.task.create({ data: { cwd: '/work', deletedAt: new Date() } });
    const hidden = await db.conversation.create({
      data: { taskId: task.id, agents: { create: { agentId: 1 } } },
    });
    expect(await whoAnswers(db, { ...user('Hello?'), conversationId: hidden.id })).toEqual([]);
  });
});
