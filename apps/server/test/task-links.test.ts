// Task links: two related tasks, stored once and shown on both.
import { expect, test } from 'vitest';
import type { TaskLink } from '@duet-lite/contract/types';
import { zTaskLink } from '@duet-lite/contract/zod';
import { tasksServer } from './tasks-setup.ts';

const { db, events, ok, fails, startRun } = await tasksServer();

const addTask = (title: string) => db.task.create({ data: { title, cwd: '/work' } });
const link = (taskId: number, relatedTaskId: number) => ({
  method: 'POST' as const,
  url: `/api/tasks/${taskId}/task-links`,
  payload: { relatedTaskId },
});

test('links two tasks, shows the link on both, and deletes it', async () => {
  const offsite = await addTask('Plan the offsite');
  const shortlist = await addTask('Share the venue shortlist');
  events.take();
  const added = zTaskLink.parse(await ok(link(offsite.id, shortlist.id), 201)) as TaskLink;
  expect(added).toMatchObject({ taskId: offsite.id, relatedTaskId: shortlist.id });
  expect(events.take()).toEqual([
    expect.objectContaining({
      change: 'created',
      resource: 'task-link',
      id: added.id,
      taskId: offsite.id,
    }),
    expect.objectContaining({
      change: 'created',
      resource: 'task-link',
      id: added.id,
      taskId: shortlist.id,
    }),
  ]);

  for (const id of [offsite.id, shortlist.id]) {
    expect(await ok({ method: 'GET', url: `/api/tasks/${id}/task-links`, as: 'anyone' })).toEqual([
      added,
    ]);
  }

  await ok({ method: 'DELETE', url: `/api/task-links/${added.id}` }, 204);
  expect(events.take().map((event) => 'change' in event && event.change)).toEqual([
    'deleted',
    'deleted',
  ]);
  expect(await ok({ method: 'GET', url: `/api/tasks/${offsite.id}/task-links` })).toEqual([]);
  await fails({ method: 'DELETE', url: `/api/task-links/${added.id}` }, 404);
});

test('refuses a link to itself, twice, or to a task that isn’t there', async () => {
  const offsite = await addTask('Plan the offsite');
  const digest = await addTask('Weekly digest');
  await fails(link(offsite.id, offsite.id), 400);
  await ok(link(offsite.id, digest.id), 201);
  expect((await fails(link(offsite.id, digest.id), 409)).code).toBe('conflict');
  await fails(link(digest.id, offsite.id), 409);
  await fails(link(offsite.id, 999), 404);
  await fails(link(999, offsite.id), 404);
  await fails({ method: 'GET', url: '/api/tasks/999/task-links' }, 404);

  const deleted = await db.task.create({
    data: { title: 'Gone', cwd: '/work', deletedAt: new Date() },
  });
  await fails(link(offsite.id, deleted.id), 404);
});

test('a run can link tasks, but only the app deletes a link', async () => {
  const offsite = await addTask('Plan the offsite');
  const venues = await addTask('Compare venues');
  const { token } = await startRun({ taskId: offsite.id });
  const added = zTaskLink.parse(
    await ok({ ...link(offsite.id, venues.id), as: { run: token } }, 201),
  );
  await fails({ method: 'DELETE', url: `/api/task-links/${added.id}`, as: { run: token } }, 403);
  await fails({ ...link(venues.id, offsite.id), as: 'anyone' }, 403);
});
