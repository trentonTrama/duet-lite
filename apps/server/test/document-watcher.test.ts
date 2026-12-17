// Noticing when Claude or the user's editor adds, changes or deletes a document's file.
import { mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { watchDocuments } from '../src/modules/documents/watcher.ts';
import { tasksServer } from './tasks-setup.ts';

const { folder, config, db, events, ok } = await tasksServer();
const task = await db.task.create({ data: { title: 'Plan the offsite', cwd: '/work' } });
const taskFolder = path.join(folder, 'tasks', String(task.id));
mkdirSync(taskFolder, { recursive: true });
// Written while duet-lite wasn't running: noticed when the watcher starts.
writeFileSync(path.join(taskFolder, 'before.md'), 'From before');
const meeting = await db.meeting.create({ data: { title: 'Venue review' } });
const meetingFolder = path.join(folder, 'meetings', String(meeting.id));
mkdirSync(meetingFolder, { recursive: true });
// Recorded as a plain artifact, as every file Claude wrote in a meeting once was.
writeFileSync(path.join(meetingFolder, 'summary.md'), 'We picked Lisbon.');
const summarizedAt = new Date('2027-03-10T16:00:00Z');
utimesSync(path.join(meetingFolder, 'summary.md'), summarizedAt, summarizedAt);
const mislabeled = await db.document.create({
  data: {
    meetingId: meeting.id,
    name: 'summary.md',
    path: `meetings/${String(meeting.id)}/summary.md`,
    mediaType: 'text/markdown',
    isText: true,
    size: 17,
    updatedAt: summarizedAt,
  },
});

const watcher = watchDocuments(config, db, events);
afterAll(() => {
  watcher.close();
});

/** Waits until `check` passes, as the watcher catches up. */
async function eventually(check: () => Promise<void>, ms = 4000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > until) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

const byName = (name: string) => db.document.findFirst({ where: { taskId: task.id, name } });

test('notices files from before it started', async () => {
  await eventually(async () => {
    expect(await byName('before.md')).toMatchObject({
      size: 11,
      mediaType: 'text/markdown',
      isText: true,
    });
  });
});

test('notices a file Claude adds, changes and deletes, and tells the app', async () => {
  events.take();
  const file = path.join(taskFolder, 'drafts', 'venues.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, 'Three venues');
  await eventually(async () => {
    expect(await byName('drafts/venues.md')).toMatchObject({ size: 12, kind: 'artifact' });
  });
  const added = await byName('drafts/venues.md');
  expect(events.take()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ change: 'created', resource: 'document', id: added?.id }),
    ]),
  );

  writeFileSync(file, 'Three venues, and a fourth');
  await eventually(async () => {
    expect((await byName('drafts/venues.md'))?.size).toBe(26);
  });

  rmSync(file);
  await eventually(async () => {
    expect(await byName('drafts/venues.md')).toBeNull();
  });
  expect(events.take()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ change: 'deleted', resource: 'document', id: added?.id }),
    ]),
  );
});

test('a task’s lessons-learned.md is its lessons', async () => {
  writeFileSync(path.join(taskFolder, 'lessons-learned.md'), 'Ask about parking first.');
  await eventually(async () => {
    expect(await byName('lessons-learned.md')).toMatchObject({ kind: 'lessons' });
  });
});

test('a meeting’s prep, summary and transcript are told apart from its other files', async () => {
  const kinds = async () =>
    Object.fromEntries(
      (await db.document.findMany({ where: { meetingId: meeting.id } })).map((d) => [
        d.name,
        d.kind,
      ]),
    );
  for (const name of ['prep.md', 'transcript.md', 'transcript-raw.md', 'recap.md']) {
    writeFileSync(path.join(meetingFolder, name), 'x');
  }
  // The same name in a task is just a file.
  writeFileSync(path.join(taskFolder, 'summary.md'), 'x');
  await eventually(async () => {
    expect(await kinds()).toEqual({
      'prep.md': 'prep',
      'summary.md': 'summary',
      'transcript.md': 'transcript',
      'transcript-raw.md': 'artifact',
      'recap.md': 'artifact',
    });
    expect(await byName('summary.md')).toMatchObject({ kind: 'artifact' });
  });
});

test('a summary recorded as an artifact becomes the summary, and keeps its time', async () => {
  await eventually(async () => {
    expect(await db.document.findUnique({ where: { id: mislabeled.id } })).toMatchObject({
      kind: 'summary',
      updatedAt: summarizedAt,
    });
  });
});

test('a folder that goes away takes its documents', async () => {
  const sub = path.join(taskFolder, 'old');
  mkdirSync(sub);
  writeFileSync(path.join(sub, 'a.md'), 'a');
  writeFileSync(path.join(sub, 'b.png'), 'b');
  await eventually(async () => {
    expect(await byName('old/b.png')).toMatchObject({ mediaType: 'image/png', isText: false });
    expect(await byName('old/a.md')).not.toBeNull();
  });
  rmSync(sub, { recursive: true });
  await eventually(async () => {
    expect(
      await db.document.count({ where: { path: { startsWith: `tasks/${task.id}/old/` } } }),
    ).toBe(0);
  });
});

test('leaves alone hidden files, other folders, deleted tasks and paths that lead elsewhere', async () => {
  writeFileSync(path.join(taskFolder, '.DS_Store'), 'x');
  writeFileSync(path.join(taskFolder, 'notes.md~'), 'x');
  writeFileSync(path.join(taskFolder, '#notes.md#'), 'x');
  writeFileSync(path.join(folder, 'stray.md'), 'x');
  const deleted = await db.task.create({
    data: { title: 'Gone', cwd: '/work', deletedAt: new Date() },
  });
  mkdirSync(path.join(folder, 'tasks', String(deleted.id)));
  writeFileSync(path.join(folder, 'tasks', String(deleted.id), 'left.md'), 'x');
  const outside = path.join(folder, 'outside');
  mkdirSync(outside);
  writeFileSync(path.join(outside, 'secret.md'), 'x');
  symlinkSync(outside, path.join(taskFolder, 'linked'));
  // A file the watcher does record, to know it has caught up with the rest.
  writeFileSync(path.join(taskFolder, 'marker.md'), 'x');
  await eventually(async () => {
    expect(await byName('marker.md')).not.toBeNull();
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const names = (await db.document.findMany()).map((document) => document.path);
  for (const name of ['.DS_Store', 'notes.md~', '#notes.md#']) {
    expect(names).not.toContain(`tasks/${task.id}/${name}`);
  }
  expect(names).not.toContain(`tasks/${deleted.id}/left.md`);
  expect(names.filter((name) => name.includes('secret') || name.includes('stray'))).toEqual([]);
});

test('an API write isn’t recorded twice', async () => {
  const response = await ok(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/documents`,
      payload: { name: 'api.md', content: 'From the app' },
    },
    201,
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(await db.document.count({ where: { path: `tasks/${task.id}/api.md` } })).toBe(1);
  expect(response).toMatchObject({ name: 'api.md' });
});
