// Documents: files that belong to a task, a meeting or a standalone conversation, kept in step with the disk.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Document } from '@duet-lite/contract/types';
import { zDocument } from '@duet-lite/contract/zod';
import { tasksServer } from './tasks-setup.ts';

const { folder, db, events, call, ok, fails, startRun } = await tasksServer();

const addTask = (title = 'Plan the offsite') => db.task.create({ data: { title, cwd: '/work' } });
const addDocument = async (url: string, payload: Record<string, unknown>) =>
  zDocument.parse(await ok({ method: 'POST', url, payload }, 201)) as Document;

test('adds a text document as a file, reads it, and tells the app', async () => {
  const task = await addTask();
  events.take();
  const travel = await addDocument(`/api/tasks/${task.id}/documents`, {
    name: 'drafts/travel.md',
    content: '# Travel\nA bus leaves at 8:00.\n',
  });
  expect(travel).toMatchObject({
    taskId: task.id,
    meetingId: null,
    conversationId: null,
    kind: 'artifact',
    name: 'drafts/travel.md',
    mediaType: 'text/markdown',
    size: 31,
    isText: true,
  });
  expect(
    readFileSync(path.join(folder, 'tasks', String(task.id), 'drafts/travel.md'), 'utf8'),
  ).toMatch(/8:00/);
  expect(events.take()).toEqual([
    expect.objectContaining({
      change: 'created',
      resource: 'document',
      id: travel.id,
      taskId: task.id,
    }),
  ]);

  const content = await call({
    method: 'GET',
    url: `/api/documents/${travel.id}/content`,
    as: 'anyone',
  });
  expect(content.statusCode).toBe(200);
  expect(content.body).toBe('# Travel\nA bus leaves at 8:00.\n');
  expect(content.headers['content-type']).toBe('text/markdown; charset=utf-8');
  expect(content.headers['x-content-type-options']).toBe('nosniff');
  expect(content.headers['content-security-policy']).toMatch(/sandbox/);
  expect(await ok({ method: 'GET', url: `/api/documents/${travel.id}`, as: 'anyone' })).toEqual(
    travel,
  );

  await fails(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/documents`,
      payload: { name: 'drafts/travel.md', content: '' },
    },
    409,
  );
});

test('lists documents newest first, by owner and by kind', async () => {
  const meeting = await db.meeting.create({ data: { title: 'Weekly sync' } });
  const conversation = await db.conversation.create({ data: {} });
  const prep = await addDocument(`/api/meetings/${meeting.id}/documents`, {
    name: 'prep.md',
    kind: 'prep',
    content: 'x',
  });
  const summary = await addDocument(`/api/meetings/${meeting.id}/documents`, {
    name: 'summary.md',
    kind: 'summary',
    content: 'y',
  });
  const notes = await addDocument(`/api/conversations/${conversation.id}/documents`, {
    name: 'notes.txt',
    content: 'z',
  });
  expect(notes).toMatchObject({ conversationId: conversation.id, mediaType: 'text/plain' });

  const ids = async (url: string) =>
    (await ok<Document[]>({ method: 'GET', url, as: 'anyone' })).map((d) => d.id);
  expect(await ids(`/api/meetings/${meeting.id}/documents`)).toEqual([summary.id, prep.id]);
  expect(await ids(`/api/conversations/${conversation.id}/documents`)).toEqual([notes.id]);
  expect(await ids('/api/documents?kind=prep')).toEqual([prep.id]);
  for (const owner of ['tasks', 'meetings', 'conversations']) {
    await fails({ method: 'GET', url: `/api/${owner}/999/documents` }, 404);
    await fails(
      {
        method: 'POST',
        url: `/api/${owner}/999/documents`,
        payload: { name: 'a.md', content: '' },
      },
      404,
    );
  }
  // A task's or meeting's conversation keeps its documents with the task or meeting.
  const task = await addTask();
  const taskChat = await db.conversation.create({ data: { taskId: task.id } });
  await fails(
    {
      method: 'POST',
      url: `/api/conversations/${taskChat.id}/documents`,
      payload: { name: 'a.md', content: '' },
    },
    400,
  );
});

test('names stay inside their folder', async () => {
  const task = await addTask();
  const url = `/api/tasks/${task.id}/documents`;
  for (const name of [
    '../escape.md',
    '/etc/passwd',
    'a/../../b.md',
    '.hidden',
    'a//b.md',
    'a\\b.md',
    '',
    'x/./y.md',
  ]) {
    await fails({ method: 'POST', url, payload: { name, content: 'x' } }, 400);
  }
  await fails({ method: 'POST', url, payload: { name: 'photo.png', content: 'x' } }, 400);
  // A name that runs into another document or folder is the caller's to change, not a failure.
  await addDocument(url, { name: 'notes.md', content: 'x' });
  await fails({ method: 'POST', url, payload: { name: 'notes.md/inside.md', content: 'x' } }, 400);
  await addDocument(url, { name: 'drafts/a.md', content: 'x' });
  await fails({ method: 'POST', url, payload: { name: 'drafts', content: 'x' } }, 409);
  expect(existsSync(path.join(folder, 'escape.md'))).toBe(false);

  // A folder Claude linked to somewhere else can't be written through, or read.
  const outside = path.join(folder, 'outside');
  mkdirSync(outside);
  mkdirSync(path.join(folder, 'tasks', String(task.id)), { recursive: true });
  symlinkSync(outside, path.join(folder, 'tasks', String(task.id), 'linked'));
  await fails({ method: 'POST', url, payload: { name: 'linked/out.md', content: 'x' } }, 404);
  expect(existsSync(path.join(outside, 'out.md'))).toBe(false);
  writeFileSync(path.join(outside, 'secret.md'), 'secret');
  const leaked = await db.document.create({
    data: { taskId: task.id, name: 'linked/secret.md', path: `tasks/${task.id}/linked/secret.md` },
  });
  await fails({ method: 'GET', url: `/api/documents/${leaked.id}/content` }, 404);
});

test('edits a document, refusing an edit made from an older copy', async () => {
  const task = await addTask();
  const doc = await addDocument(`/api/tasks/${task.id}/documents`, {
    name: 'plan.md',
    content: 'one',
  });
  const file = path.join(folder, 'tasks', String(task.id), 'plan.md');
  const edited = zDocument.parse(
    await ok({
      method: 'PATCH',
      url: `/api/documents/${doc.id}`,
      payload: { content: 'two!', lastSeenAt: doc.updatedAt },
    }),
  );
  expect(edited.size).toBe(4);
  expect(readFileSync(file, 'utf8')).toBe('two!');

  // Claude changes the file on disk: reading notices, and an edit from the older copy is refused.
  writeFileSync(file, 'three, from Claude');
  const later = new Date(Date.parse(edited.updatedAt) + 5000);
  utimesSync(file, later, later);
  events.take();
  const read = zDocument.parse(await ok({ method: 'GET', url: `/api/documents/${doc.id}` }));
  // Setting a file's time can lose a fraction of a millisecond, so compare with what the file says.
  expect(read).toMatchObject({ size: 18, updatedAt: statSync(file).mtime.toISOString() });
  expect(events.take()).toEqual([
    expect.objectContaining({ change: 'updated', resource: 'document', id: doc.id }),
  ]);
  const stale = await fails(
    {
      method: 'PATCH',
      url: `/api/documents/${doc.id}`,
      payload: { content: 'mine', lastSeenAt: edited.updatedAt },
    },
    409,
  );
  expect(stale.code).toBe('conflict');
  expect(readFileSync(file, 'utf8')).toBe('three, from Claude');
  await ok({ method: 'PATCH', url: `/api/documents/${doc.id}`, payload: { content: 'mine' } });
  expect(readFileSync(file, 'utf8')).toBe('mine');
});

test('deleting a document moves its file to the trash and takes its tags', async () => {
  const task = await addTask();
  const doc = await addDocument(`/api/tasks/${task.id}/documents`, {
    name: 'old.md',
    content: 'x',
  });
  const conversation = await db.conversation.create({ data: {} });
  await db.conversationTag.create({
    data: { conversationId: conversation.id, resource: 'document', resourceId: doc.id },
  });
  await ok({ method: 'DELETE', url: `/api/documents/${doc.id}` }, 204);
  expect(existsSync(path.join(folder, 'tasks', String(task.id), 'old.md'))).toBe(false);
  expect(readFileSync(path.join(folder, 'trash', 'tasks', String(task.id), 'old.md'), 'utf8')).toBe(
    'x',
  );
  expect(
    await db.conversationTag.count({ where: { resource: 'document', resourceId: doc.id } }),
  ).toBe(0);
  await fails({ method: 'GET', url: `/api/documents/${doc.id}` }, 404);
  await fails({ method: 'DELETE', url: `/api/documents/${doc.id}` }, 404);
});

test('only the app adds, edits or deletes a document', async () => {
  const task = await addTask();
  const { token } = await startRun({ taskId: task.id });
  const doc = await addDocument(`/api/tasks/${task.id}/documents`, { name: 'a.md', content: 'x' });
  await fails(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/documents`,
      payload: { name: 'b.md', content: 'x' },
      as: { run: token },
    },
    403,
  );
  await fails(
    {
      method: 'PATCH',
      url: `/api/documents/${doc.id}`,
      payload: { content: 'y' },
      as: { run: token },
    },
    403,
  );
  await fails({ method: 'DELETE', url: `/api/documents/${doc.id}`, as: { run: token } }, 403);
});

test('finds web links in a task’s description, messages and documents, newest first', async () => {
  const task = await db.task.create({
    data: {
      title: 'Venues',
      cwd: '/work',
      description: 'See https://example.com/brief.',
      updatedAt: new Date('2026-12-01T00:00:00Z'),
    },
  });
  const conversation = await db.conversation.create({ data: { taskId: task.id } });
  const message = await db.message.create({
    data: {
      conversationId: conversation.id,
      author: 'agent',
      body: 'Try [the venue list](https://example.com/venues) and https://example.com/brief',
      createdAt: new Date('2026-12-02T00:00:00Z'),
    },
  });
  const doc = await addDocument(`/api/tasks/${task.id}/documents`, {
    name: 'links.md',
    content: 'Map: https://example.com/map)',
  });
  const links = await ok({ method: 'GET', url: `/api/tasks/${task.id}/web-links`, as: 'anyone' });
  expect(links).toEqual([
    { url: 'https://example.com/map', text: null, messageId: null, documentId: doc.id },
    {
      url: 'https://example.com/venues',
      text: 'the venue list',
      messageId: message.id,
      documentId: null,
    },
    { url: 'https://example.com/brief', text: null, messageId: message.id, documentId: null },
  ]);

  const meeting = await db.meeting.create({
    data: { title: 'Sync', syncedDescription: 'Join at https://meet.example.com/abc' },
  });
  expect(await ok({ method: 'GET', url: `/api/meetings/${meeting.id}/web-links` })).toEqual([
    { url: 'https://meet.example.com/abc', text: null, messageId: null, documentId: null },
  ]);
  expect(
    await ok({ method: 'GET', url: `/api/conversations/${conversation.id}/web-links` }),
  ).toHaveLength(2);
  for (const owner of ['tasks', 'meetings', 'conversations']) {
    await fails({ method: 'GET', url: `/api/${owner}/999/web-links` }, 404);
  }
});
