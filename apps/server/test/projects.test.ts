// Projects and their context folders, through the API as the app calls it.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zContextFile, zContextFileContent, zProject } from '@duet-lite/contract/zod';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { testDatabase } from './database.ts';

const { config, db } = await testDatabase();
const tokens = new Tokens();
const runToken = tokens.startRun(7);
const sent: ServerEvent[] = [];
const events = new Events();
// What went out, without opening a stream: events.test.ts covers the stream itself.
events['send'] = (event: ServerEvent) => sent.push(event);
const app = await buildServer(config, db, { tokens, events });
beforeAll(() => app.ready());
afterAll(() => app.close());

function call(options: InjectOptions & { as?: 'app' | 'run' | 'anyone' }) {
  const { as = 'app', headers, ...rest } = options;
  const credentials =
    as === 'app'
      ? { 'x-duet-token': tokens.app }
      : as === 'run'
        ? { authorization: `Bearer ${runToken}` }
        : {};
  return app.inject({ ...rest, headers: { host: 'localhost:4320', ...credentials, ...headers } });
}

const post = (payload: object) => call({ method: 'POST', url: '/api/projects', payload });

// A context folder with a little of everything the listing must and mustn't show.
const outside = mkdtempSync(path.join(tmpdir(), 'duet-outside-'));
writeFileSync(path.join(outside, 'secret.txt'), 'not for Claude');
const folder = mkdtempSync(path.join(tmpdir(), 'duet-context-'));
mkdirSync(path.join(folder, 'last-year'));
writeFileSync(path.join(folder, 'last-year', 'recap.md'), '# Last year’s offsite\n');
writeFileSync(path.join(folder, 'budget.csv'), 'item,cost\nvenue,4000\n');
writeFileSync(path.join(folder, 'photo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1]));
writeFileSync(path.join(folder, '.hidden'), 'skip me');
mkdirSync(path.join(folder, 'node_modules'));
writeFileSync(path.join(folder, 'node_modules', 'dep.js'), 'skip me');
symlinkSync(path.join(outside, 'secret.txt'), path.join(folder, 'link.txt'));
symlinkSync(outside, path.join(folder, 'elsewhere'));

test('adds a project, with a key made from its title', async () => {
  const response = await post({ title: '  Website launch ', brief: 'Live by June.' });
  expect(response.statusCode).toBe(201);
  const project = zProject.parse(response.json());
  expect(project).toMatchObject({
    key: 'WEBSI',
    title: 'Website launch',
    status: 'active',
    brief: 'Live by June.',
    cwd: null,
    contextFolder: null,
    counts: { tasks: 0, open: 0, closed: 0, unread: 0, running: 0 },
  });
  expect(sent.at(-1)).toMatchObject({ change: 'created', resource: 'project', id: project.id });

  // The same title again gets the next free key.
  expect((await post({ title: 'Website launch' })).json()).toMatchObject({ key: 'WEBSI2' });
  expect((await post({ title: 'Q3 board deck' })).json()).toMatchObject({ key: 'BOARD' });
});

test('takes a key as given, in capitals, and refuses one that is taken', async () => {
  const response = await post({ title: 'Acme renewal', key: 'acme' });
  expect(response.json()).toMatchObject({ key: 'ACME' });
  const taken = await post({ title: 'Another Acme', key: 'Acme' });
  expect(taken.statusCode).toBe(409);
  expect(taken.json()).toMatchObject({ error: { code: 'conflict' } });
});

test('refuses a blank title, a bad key, and folders that aren’t there', async () => {
  expect((await post({ title: '   ' })).statusCode).toBe(400);
  expect((await post({ title: 'Bad key', key: '1ABC' })).statusCode).toBe(400);
  const gone = await post({ title: 'Gone', cwd: path.join(folder, 'nope') });
  expect(gone.statusCode).toBe(400);
  const file = await post({ title: 'File', contextFolder: path.join(folder, 'budget.csv') });
  expect(file.statusCode).toBe(400);
});

test('only the app may add, change or delete a project; anyone may read', async () => {
  expect(
    (await call({ method: 'POST', url: '/api/projects', payload: { title: 'x' }, as: 'run' }))
      .statusCode,
  ).toBe(403);
  const project = zProject.parse((await post({ title: 'Readable' })).json());
  const read = await call({ url: `/api/projects/${project.id}`, as: 'anyone' });
  expect(read.statusCode).toBe(200);
  const change = {
    method: 'PATCH' as const,
    url: `/api/projects/${project.id}`,
    payload: { brief: 'x' },
  };
  expect((await call({ ...change, as: 'run' })).statusCode).toBe(403);
  expect(
    (await call({ method: 'DELETE', url: `/api/projects/${project.id}`, as: 'anyone' })).statusCode,
  ).toBe(403);
});

test('changes only what is sent, and clears a folder with null', async () => {
  const project = zProject.parse(
    (await post({ title: 'Team offsite', contextFolder: folder })).json(),
  );
  expect(project.contextFolder).toBe(folder);
  const response = await call({
    method: 'PATCH',
    url: `/api/projects/${project.id}`,
    payload: { brief: 'Two days in March.', status: 'paused' },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({
    title: 'Team offsite',
    brief: 'Two days in March.',
    status: 'paused',
    contextFolder: folder,
  });
  expect(sent.at(-1)).toMatchObject({ change: 'updated', resource: 'project', id: project.id });

  const cleared = await call({
    method: 'PATCH',
    url: `/api/projects/${project.id}`,
    payload: { contextFolder: null },
  });
  expect(cleared.json()).toMatchObject({ contextFolder: null });

  const missing = await call({
    method: 'PATCH',
    url: '/api/projects/9999',
    payload: { brief: 'x' },
  });
  expect(missing.statusCode).toBe(404);
});

test('counts its tasks: open, closed, unread and running', async () => {
  const project = zProject.parse((await post({ title: 'Counted' })).json());
  const agent = await db.agent.create({ data: { handle: 'counter', name: 'Counter' } });
  const task = (status: string) =>
    db.task.create({ data: { title: status, status, cwd: '/work', projectId: project.id } });
  const open = await task('open');
  await task('done');
  await task('dismissed');
  const running = await task('in-progress');
  await db.task.create({
    data: { title: 'gone', cwd: '/work', projectId: project.id, deletedAt: new Date() },
  });
  await db.conversation.create({
    data: { taskId: open.id, lastReadAt: new Date(1000), lastMessageAt: new Date(2000) },
  });
  await db.run.create({
    data: { agentId: agent.id, taskId: running.id, kind: 'task', status: 'running' },
  });

  const response = await call({ url: `/api/projects/${project.id}`, as: 'anyone' });
  const { counts } = zProject.parse(response.json());
  expect(counts).toEqual({ tasks: 4, open: 2, closed: 2, unread: 1, running: 1 });
  const listed = zProject.array().parse((await call({ url: '/api/projects' })).json());
  expect(listed.find((p) => p.id === project.id)?.counts).toEqual(counts);
});

test('deleting a project leaves its tasks, with no project', async () => {
  const project = zProject.parse((await post({ title: 'Short lived' })).json());
  const task = await db.task.create({
    data: { title: 'stays', cwd: '/work', projectId: project.id },
  });
  const response = await call({ method: 'DELETE', url: `/api/projects/${project.id}` });
  expect(response.statusCode).toBe(204);
  expect(sent.at(-1)).toMatchObject({ change: 'deleted', resource: 'project', id: project.id });
  expect(await db.task.findUnique({ where: { id: task.id } })).toMatchObject({ projectId: null });
  expect((await call({ url: `/api/projects/${project.id}` })).statusCode).toBe(404);
  expect((await call({ method: 'DELETE', url: `/api/projects/${project.id}` })).statusCode).toBe(
    404,
  );
});

test('lists the context folder, skipping hidden files, dependencies and links', async () => {
  const project = zProject.parse((await post({ title: 'Listed', contextFolder: folder })).json());
  const response = await call({ url: `/api/projects/${project.id}/context-files`, as: 'anyone' });
  expect(response.statusCode).toBe(200);
  const files = zContextFile.array().parse(response.json());
  expect(files.map((file) => file.path)).toEqual(['budget.csv', 'last-year/recap.md', 'photo.png']);

  const none = zProject.parse((await post({ title: 'No folder' })).json());
  expect((await call({ url: `/api/projects/${none.id}/context-files` })).json()).toEqual([]);
});

test('reads a context file, with text only when it is text', async () => {
  const project = zProject.parse((await post({ title: 'Read', contextFolder: folder })).json());
  const read = (file: string) =>
    call({ url: `/api/projects/${project.id}/context-files/${encodeURIComponent(file)}` });

  const recap = await read('last-year/recap.md');
  expect(recap.statusCode).toBe(200);
  expect(zContextFileContent.parse(recap.json())).toMatchObject({
    path: 'last-year/recap.md',
    text: '# Last year’s offsite\n',
  });
  expect((await read('photo.png')).json()).toMatchObject({ path: 'photo.png', text: null });
});

test('never reads outside the context folder', async () => {
  const project = zProject.parse((await post({ title: 'Guarded', contextFolder: folder })).json());
  const read = (file: string) =>
    call({ url: `/api/projects/${project.id}/context-files/${encodeURIComponent(file)}` });
  for (const file of [
    '../' + path.basename(outside) + '/secret.txt',
    'last-year/../../secret.txt',
    path.join(outside, 'secret.txt'),
    'link.txt',
    'elsewhere/secret.txt',
    '.hidden',
    'node_modules/dep.js',
    'last-year',
    'nope.md',
  ]) {
    const response = await read(file);
    expect(response.statusCode, file).toBe(404);
    expect(response.body).not.toContain('not for Claude');
  }
});

test('a context folder that is gone is a 404', async () => {
  const gone = mkdtempSync(path.join(tmpdir(), 'duet-gone-'));
  const project = zProject.parse((await post({ title: 'Moved', contextFolder: gone })).json());
  await db.project.update({
    where: { id: project.id },
    data: { contextFolder: path.join(gone, 'x') },
  });
  expect((await call({ url: `/api/projects/${project.id}/context-files` })).statusCode).toBe(404);
});

test('a skipped folder is skipped whatever its case, and big files have no text', async () => {
  const project = zProject.parse((await post({ title: 'Cased', contextFolder: folder })).json());
  writeFileSync(path.join(folder, 'big.txt'), 'x'.repeat(1024 * 1024 + 1));
  const read = (file: string) =>
    call({ url: `/api/projects/${project.id}/context-files/${encodeURIComponent(file)}` });
  expect((await read('NODE_MODULES/dep.js')).statusCode).toBe(404);
  expect((await read('big.txt')).json()).toMatchObject({ size: 1024 * 1024 + 1, text: null });
});

test('changing or deleting a project deleted meanwhile is a 404', async () => {
  const url = `/api/projects/${zProject.parse((await post({ title: 'Raced' })).json()).id}`;
  const row = await db.project.findFirstOrThrow({ where: { title: 'Raced' } });
  // As if another window deleted it right after this request looked it up.
  await db.project.delete({ where: { id: row.id } });
  const lookup = vi.spyOn(db.project, 'findUnique').mockResolvedValue(row);
  try {
    expect((await call({ method: 'PATCH', url, payload: { brief: 'x' } })).statusCode).toBe(404);
    expect((await call({ method: 'DELETE', url })).statusCode).toBe(404);
    expect(lookup).toHaveBeenCalledTimes(2);
  } finally {
    vi.restoreAllMocks();
  }
});
