// Agents: add, change, turn off. Every copy starts with Claude, which can't be deleted.
import { expect, test } from 'vitest';
import { zAgent } from '@duet-lite/contract/zod';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { testDatabase } from './database.ts';
import { expectError, seededApi } from './api.ts';

const { db, events, call } = await seededApi();

const readAll = (response: { json: () => unknown }) =>
  (response.json() as unknown[]).map((item) => zAgent.parse(item));

test('lists the agents, Claude first', async () => {
  const response = await call({ method: 'GET', url: '/api/agents', as: 'anyone' });
  expect(response.statusCode).toBe(200);
  expect(readAll(response).map(({ handle }) => handle)).toEqual(['claude', 'researcher', 'editor']);
});

test('starts with Claude on an empty database', async () => {
  const { config, db: empty } = await testDatabase();
  const tokens = new Tokens();
  const app = await buildServer(config, empty, { tokens });
  const response = await app.inject({
    method: 'GET',
    url: '/api/agents',
    headers: { host: `localhost:${config.port}` },
  });
  expect(readAll(response)).toMatchObject([{ handle: 'claude', name: 'Claude', isEnabled: true }]);
  expect(await empty.agent.findFirst()).toMatchObject({ isBuiltIn: true });
  await app.close();
});

test('adds one, with the fields left out at their defaults', async () => {
  events.take();
  const response = await call({
    method: 'POST',
    url: '/api/agents',
    payload: {
      handle: 'planner',
      name: 'Planner',
      instructions: 'Break big ideas into small tasks.',
    },
  });
  expect(response.statusCode).toBe(201);
  const agent = zAgent.parse(response.json());
  expect(agent).toMatchObject({ handle: 'planner', description: '', isEnabled: true });
  expect(events.take()).toMatchObject([{ change: 'created', resource: 'agent', id: agent.id }]);
  const read = await call({ method: 'GET', url: `/api/agents/${agent.id}`, as: 'anyone' });
  expect(zAgent.parse(read.json())).toEqual(agent);
});

test('refuses a handle that is taken, badly formed, or a blank name', async () => {
  const taken = await call({
    method: 'POST',
    url: '/api/agents',
    payload: { handle: 'claude', name: 'Other' },
  });
  expectError(taken, 409, 'conflict');
  for (const payload of [
    { handle: 'Bad Handle', name: 'X' },
    { handle: 'ok-handle', name: '  ' },
  ]) {
    expectError(await call({ method: 'POST', url: '/api/agents', payload }), 400, 'bad_request');
  }
  const rename = await call({
    method: 'PATCH',
    url: '/api/agents/2',
    payload: { handle: 'editor' },
  });
  expectError(rename, 409, 'conflict');
});

test('changes one, keeping what was not sent, and turns it off', async () => {
  events.take();
  const response = await call({
    method: 'PATCH',
    url: '/api/agents/2',
    payload: { description: 'Finds things out, with sources.', isEnabled: false },
  });
  expect(zAgent.parse(response.json())).toMatchObject({
    handle: 'researcher',
    description: 'Finds things out, with sources.',
    isEnabled: false,
  });
  expect(events.take()).toMatchObject([{ change: 'updated', resource: 'agent', id: 2 }]);
  // Its own handle is not taken by itself.
  const same = await call({
    method: 'PATCH',
    url: '/api/agents/2',
    payload: { handle: 'researcher', isEnabled: true },
  });
  expect(same.statusCode).toBe(200);
  expectError(
    await call({ method: 'PATCH', url: '/api/agents/999', payload: {} }),
    404,
    'not_found',
  );
});

test('deletes one that never wrote, and refuses Claude and agents that have', async () => {
  const added = zAgent.parse(
    (
      await call({
        method: 'POST',
        url: '/api/agents',
        payload: { handle: 'helper', name: 'Helper' },
      })
    ).json(),
  );
  await db.conversationAgent.create({
    data: { conversationId: 5, agentId: added.id, position: 9 },
  });
  events.take();
  expect((await call({ method: 'DELETE', url: `/api/agents/${added.id}` })).statusCode).toBe(204);
  expect(events.take()).toMatchObject([
    { change: 'deleted', resource: 'agent', id: added.id },
    { change: 'updated', resource: 'conversation', id: 5, conversationId: 5 },
  ]);
  // It leaves the conversations it was in.
  expect(await db.conversationAgent.count({ where: { agentId: added.id } })).toBe(0);

  expectError(await call({ method: 'DELETE', url: '/api/agents/1' }), 409, 'conflict');
  // The researcher has written in conversation 5.
  expectError(await call({ method: 'DELETE', url: '/api/agents/2' }), 409, 'conflict');
  expectError(await call({ method: 'DELETE', url: '/api/agents/999' }), 404, 'not_found');
});

test('only the app changes agents', async () => {
  for (const [method, url] of [
    ['POST', '/api/agents'],
    ['PATCH', '/api/agents/2'],
    ['DELETE', '/api/agents/3'],
  ] as const) {
    const response = await call({
      method,
      url,
      payload: method === 'DELETE' ? undefined : { handle: 'xx', name: 'X' },
      as: 'anyone',
    });
    expectError(response, 403, 'forbidden');
  }
});
