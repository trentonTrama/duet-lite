// Memories: who may save them, review, search, the limits, refusing secrets, and what Claude gets.
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zMemory, zMemoryPreview } from '@duet-lite/contract/zod';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { MEMORY_BUDGET } from '../src/modules/memories/memory-preview.ts';
import { testDatabase } from './database.ts';

const { config, db } = await testDatabase();
const tokens = new Tokens();
const sent: ServerEvent[] = [];
const events = new Events();
events['send'] = (event: ServerEvent) => sent.push(event);
const app = await buildServer(config, db, { tokens, events });
beforeAll(() => app.ready());
afterAll(() => app.close());

// A run working on a task in a project, as the runner will make one.
const project = await db.project.create({ data: { key: 'OFF', title: 'Team offsite' } });
const other = await db.project.create({ data: { key: 'KB', title: 'Knowledge base' } });
const task = await db.task.create({
  data: { title: 'Book venue', cwd: '/work', projectId: project.id },
});
const agent = await db.agent.create({ data: { handle: 'claude', name: 'Claude' } });
const run = await db.run.create({ data: { agentId: agent.id, taskId: task.id, kind: 'task' } });
const runToken = tokens.startRun(run.id);

type As = 'app' | 'run' | 'anyone';
function call(options: InjectOptions & { as?: As }) {
  const { as = 'app', headers, ...rest } = options;
  const credentials =
    as === 'app'
      ? { 'x-duet-token': tokens.app }
      : as === 'run'
        ? { authorization: `Bearer ${runToken}` }
        : {};
  return app.inject({ ...rest, headers: { host: 'localhost:4320', ...credentials, ...headers } });
}
const save = (payload: object, as: As = 'app') =>
  call({ method: 'POST', url: '/api/memories', payload, as });
const change = (id: number, payload: object, as: As = 'app') =>
  call({ method: 'PATCH', url: `/api/memories/${id}`, payload, as });
const preview = async (query = '') =>
  zMemoryPreview.parse((await call({ url: `/api/memory-preview${query}`, as: 'anyone' })).json());

test('the user’s memory is theirs and reviewed; its body defaults to its title', async () => {
  const response = await save({ title: '  Prefers   short emails ', kind: 'preference' });
  expect(response.statusCode).toBe(201);
  const memory = zMemory.parse(response.json());
  expect(memory).toMatchObject({
    title: 'Prefers short emails',
    body: 'Prefers short emails',
    kind: 'preference',
    author: 'user',
    isReviewed: true,
    status: 'active',
  });
  expect(sent.at(-1)).toMatchObject({ change: 'created', resource: 'memory', id: memory.id });
});

test('a run’s memory is Claude’s, needs review, and comes from the run’s task', async () => {
  const response = await save(
    { title: 'Priya Shah (operations)', body: 'Approves travel.', taskId: 9999 },
    'run',
  );
  expect(response.statusCode).toBe(201);
  expect(response.json()).toMatchObject({ author: 'claude', isReviewed: false, taskId: task.id });
});

test('a run can’t save while auto-save is off, and the user still can', async () => {
  await db.settings.create({ data: { id: 1, isMemoryAutoSaveOn: false } });
  try {
    const refused = await save({ title: 'Not saved' }, 'run');
    expect(refused.statusCode).toBe(403);
    expect((await save({ title: 'Saved by the user' })).statusCode).toBe(201);
  } finally {
    await db.settings.delete({ where: { id: 1 } });
  }
  expect((await save({}, 'anyone')).statusCode).toBe(403);
});

test('refuses anything that looks like a password or key', async () => {
  for (const body of [
    'password: hunter22',
    'The key is sk-abcdefghijklmnop1234',
    'xoxb-1234567890-abcdef',
    'AKIAABCDEFGHIJKLMNOP',
    '-----BEGIN RSA PRIVATE KEY-----',
  ]) {
    const response = await save({ title: 'Credentials', body });
    expect(response.statusCode, body).toBe(400);
  }
  const memory = zMemory.parse((await save({ title: 'Safe for now' })).json());
  expect((await change(memory.id, { body: 'password=hunter22' })).statusCode).toBe(400);
});

test('keeps memories short', async () => {
  expect((await save({ title: 'x'.repeat(121) })).statusCode).toBe(400);
  expect((await save({ title: 'Long', body: 'x'.repeat(4001) })).statusCode).toBe(400);
  expect((await save({ title: '   ' })).statusCode).toBe(400);
});

test('refuses a second active memory with the same title for the same project', async () => {
  await save({ title: 'Offsite budget', body: '$800 each.', projectId: project.id });
  const same = await save({ title: 'offsite  BUDGET!', projectId: project.id });
  expect(same.statusCode).toBe(409);
  // Another project, or none, is a different memory.
  expect((await save({ title: 'Offsite budget', projectId: other.id })).statusCode).toBe(201);
  expect((await save({ title: 'Offsite budget', projectId: 9999 })).statusCode).toBe(400);
});

test('a run’s change needs review again, and only the user can mark it reviewed', async () => {
  const memory = zMemory.parse((await save({ title: 'Venue shortlist' })).json());
  const byRun = await change(memory.id, { body: 'Three venues.' }, 'run');
  expect(byRun.json()).toMatchObject({ body: 'Three venues.', isReviewed: false, author: 'user' });
  expect((await change(memory.id, { isReviewed: true }, 'run')).statusCode).toBe(403);
  const reviewed = await change(memory.id, { isReviewed: true });
  expect(reviewed.json()).toMatchObject({ isReviewed: true });
  expect(sent.at(-1)).toMatchObject({ change: 'updated', resource: 'memory', id: memory.id });
  expect((await change(9999, { body: 'x' })).statusCode).toBe(404);
});

test('archiving frees the title; making it active again checks it', async () => {
  const first = zMemory.parse((await save({ title: 'Office address' })).json());
  await change(first.id, { status: 'archived' });
  const second = zMemory.parse((await save({ title: 'Office address' })).json());
  expect((await change(first.id, { status: 'active' })).statusCode).toBe(409);
  expect((await change(second.id, { title: 'New office address' })).statusCode).toBe(200);
});

test('searches by words that must all appear, ignoring case and punctuation', async () => {
  await save({ title: 'Catering (vegetarian)', body: 'Half the team eats no meat.' });
  const found = async (search: string) =>
    zMemory
      .array()
      .parse((await call({ url: `/api/memories?search=${encodeURIComponent(search)}` })).json())
      .map((memory) => memory.title);
  expect(await found('VEGETARIAN meat')).toEqual(['Catering (vegetarian)']);
  expect(await found('vegetarian fish')).toEqual([]);
  expect((await found('')).length).toBeGreaterThan(3);
});

test('lists a project’s memories, and only the app deletes one', async () => {
  const listed = zMemory
    .array()
    .parse((await call({ url: `/api/projects/${project.id}/memories` })).json());
  expect(listed.map((memory) => memory.projectId)).toEqual(listed.map(() => project.id));
  expect(listed.length).toBeGreaterThan(0);
  expect((await call({ url: '/api/projects/9999/memories' })).statusCode).toBe(404);

  const memory = zMemory.parse((await save({ title: 'Delete me' })).json());
  const url = `/api/memories/${memory.id}`;
  expect((await call({ method: 'DELETE', url, as: 'run' })).statusCode).toBe(403);
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(204);
  expect(sent.at(-1)).toMatchObject({ change: 'deleted', resource: 'memory', id: memory.id });
  expect((await call({ url })).statusCode).toBe(404);
});

test('the preview is what Claude gets: about me, then pinned, project, and the rest', async () => {
  await db.memory.deleteMany();
  await db.settings.create({ data: { id: 1, aboutMe: 'I run the events team.' } });
  const general = zMemory.parse((await save({ title: 'Prefers short emails' })).json());
  const pinned = zMemory.parse((await save({ title: 'Signs as Sam', isPinned: true })).json());
  const own = zMemory.parse(
    (await save({ title: 'Budget', body: '$800 each.', projectId: project.id })).json(),
  );
  const elsewhere = zMemory.parse((await save({ title: 'KB owner', projectId: other.id })).json());
  const archived = zMemory.parse((await save({ title: 'Old address' })).json());
  await change(archived.id, { status: 'archived' });

  const forTask = await preview(`?taskId=${task.id}`);
  expect(forTask.memoryIds).toEqual([pinned.id, own.id, general.id]);
  expect(forTask.availableCount).toBe(3);
  expect(forTask.text).toContain('## About the user');
  expect(forTask.text).toContain('I run the events team.');
  expect(forTask.text).toContain(`- [#${own.id} fact · OFF] **Budget**: $800 each.`);
  expect(forTask.text).toContain(`- [#${pinned.id} fact · pinned] **Signs as Sam**\n`);
  expect(forTask.text).not.toContain('KB owner');
  expect(forTask.length).toBe(forTask.text.length);
  expect(forTask.maxLength).toBe(MEMORY_BUDGET);

  expect((await preview(`?projectId=${other.id}`)).memoryIds).toEqual([
    pinned.id,
    elsewhere.id,
    general.id,
  ]);
  expect((await preview()).memoryIds).toEqual([pinned.id, general.id]);
  expect((await call({ url: '/api/memory-preview?taskId=9999' })).statusCode).toBe(404);
});

test('the preview stops at the budget, but always sends pinned memories', async () => {
  await db.memory.deleteMany();
  const body = 'x'.repeat(700);
  await db.memory.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({ title: `Note ${i}`, body })),
  });
  await db.memory.create({ data: { title: 'Pinned', body, isPinned: true } });
  const full = await preview();
  expect(full.availableCount).toBe(31);
  expect(full.memoryIds.length).toBeLessThan(31);
  expect(full.memoryIds.length).toBeGreaterThan(10);
  expect(full.text).toContain('**Pinned**');
  expect(full.text).toMatch(/more not shown/);
});

test('with auto-save off, a run can’t change a memory either; a blank body says the title', async () => {
  const memory = zMemory.parse((await save({ title: 'Parking', body: 'Level 2.' })).json());
  await db.settings.upsert({
    where: { id: 1 },
    create: { id: 1, isMemoryAutoSaveOn: false },
    update: { isMemoryAutoSaveOn: false },
  });
  try {
    expect((await change(memory.id, { body: 'Level 3.' }, 'run')).statusCode).toBe(403);
  } finally {
    await db.settings.update({ where: { id: 1 }, data: { isMemoryAutoSaveOn: true } });
  }
  expect((await change(memory.id, { body: '  ' })).json()).toMatchObject({ body: 'Parking' });
});
