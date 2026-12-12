// Action items: added under an agenda, linked to an item on the same agenda and to a task, listed every way the spec
// lists them, and cleared of a task that's deleted.
import { expect, test } from 'vitest';
import { zActionItem } from '@duet-lite/contract/zod';
import { expectError, testApi } from './api.ts';

const { db, tokens, sent, call } = await testApi();

const at = new Date('2027-04-01T10:00:00Z');
const meeting = await db.meeting.create({ data: { title: 'Launch review', startsAt: at } });
const otherMeeting = await db.meeting.create({ data: { title: 'Design crit', startsAt: at } });
const agenda = await db.agenda.create({ data: { meetingId: meeting.id } });
const otherAgenda = await db.agenda.create({ data: { meetingId: otherMeeting.id } });
const item = await db.agendaItem.create({
  data: { agendaId: agenda.id, title: 'Docs', position: 1 },
});
const otherItem = await db.agendaItem.create({
  data: { agendaId: otherAgenda.id, title: 'Colors', position: 1 },
});
const task = await db.task.create({ data: { title: 'Write the launch post', cwd: '/work' } });
const agent = await db.agent.create({ data: { handle: 'summarizer' } });
const run = await db.run.create({
  data: { agentId: agent.id, meetingId: meeting.id, kind: 'summary' },
});
const otherRun = await db.run.create({
  data: { agentId: agent.id, meetingId: otherMeeting.id, kind: 'summary' },
});
const runToken = tokens.startRun(run.id);
const otherRunToken = tokens.startRun(otherRun.id);

const addUrl = `/api/agendas/${agenda.id}/action-items`;
const actionOf = (response: { json: () => unknown }) => zActionItem.parse(response.json());
const idsOf = async (url: string) =>
  zActionItem
    .array()
    .parse((await call({ url })).json())
    .map((action) => action.id);

let first = 0;
let second = 0;

test('a run adds action items to its own meeting’s agenda, with its task already made', async () => {
  const body = {
    title: 'Publish the docs',
    owner: 'Rae Kim',
    dueOn: '2027-04-08',
    agendaItemId: item.id,
    taskId: task.id,
  };
  const response = await call({
    method: 'POST',
    url: addUrl,
    payload: body,
    as: { run: runToken },
  });
  expect(response.statusCode).toBe(201);
  const action = actionOf(response);
  first = action.id;
  expect(action).toMatchObject({ ...body, agendaId: agenda.id, status: 'open' });
  expect(sent).toContainEqual(
    expect.objectContaining({
      resource: 'action-item',
      id: first,
      meetingId: meeting.id,
      taskId: task.id,
    }),
  );
  second = actionOf(
    await call({
      method: 'POST',
      url: addUrl,
      payload: { title: 'Book the room', status: 'done' },
    }),
  ).id;

  const other = await call({
    method: 'POST',
    url: addUrl,
    payload: { title: 'x' },
    as: { run: otherRunToken },
  });
  expectError(other, 403, 'forbidden');
  expectError(
    await call({ method: 'POST', url: addUrl, payload: { title: 'x' }, as: 'anyone' }),
    403,
    'forbidden',
  );
});

test('its agenda item must be on the same agenda, its task must be there, and its due date a real day', async () => {
  const wrongItem = { title: 'x', agendaItemId: otherItem.id };
  expectError(await call({ method: 'POST', url: addUrl, payload: wrongItem }), 400, 'bad_request');
  expectError(
    await call({ method: 'POST', url: addUrl, payload: { title: 'x', taskId: 999 } }),
    400,
    'bad_request',
  );
  expectError(
    await call({ method: 'POST', url: addUrl, payload: { title: 'x', dueOn: '2027-02-30' } }),
    400,
    'bad_request',
  );
  const url = `/api/action-items/${second}`;
  expectError(
    await call({ method: 'PATCH', url, payload: { agendaItemId: otherItem.id } }),
    400,
    'bad_request',
  );
  expectError(
    await call({ method: 'POST', url: '/api/agendas/999/action-items', payload: { title: 'x' } }),
    404,
    'not_found',
  );
});

test('lists them by agenda, agenda item, meeting, task and status', async () => {
  expect(await idsOf(`/api/agendas/${agenda.id}/action-items`)).toEqual([first, second]);
  expect(await idsOf(`/api/agenda-items/${item.id}/action-items`)).toEqual([first]);
  expect(await idsOf(`/api/meetings/${meeting.id}/action-items`)).toEqual([first, second]);
  expect(await idsOf(`/api/meetings/${otherMeeting.id}/action-items`)).toEqual([]);
  expect(await idsOf(`/api/tasks/${task.id}/action-items`)).toEqual([first]);
  expect(await idsOf('/api/action-items?status=done')).toEqual([second]);
  expect(await idsOf('/api/action-items')).toEqual([first, second]);
  for (const url of [
    '/api/agendas/999/action-items',
    '/api/agenda-items/999/action-items',
    '/api/meetings/999/action-items',
    '/api/tasks/999/action-items',
    '/api/action-items/999',
  ]) {
    expectError(await call({ url }), 404, 'not_found');
  }
});

test('the app gives one a task, and its old task hears it lost one', async () => {
  const newer = await db.task.create({ data: { title: 'Book a bigger room', cwd: '/work' } });
  const url = `/api/action-items/${second}`;
  expectError(
    await call({ method: 'PATCH', url, payload: { taskId: newer.id }, as: { run: runToken } }),
    403,
    'forbidden',
  );
  const given = actionOf(
    await call({ method: 'PATCH', url, payload: { taskId: newer.id, owner: 'Sol Ortiz' } }),
  );
  expect(given).toMatchObject({ taskId: newer.id, owner: 'Sol Ortiz', status: 'done' });
  const moved = actionOf(await call({ method: 'PATCH', url, payload: { taskId: task.id } }));
  expect(moved.taskId).toBe(task.id);
  expect(sent).toContainEqual(
    expect.objectContaining({ resource: 'action-item', id: second, taskId: newer.id }),
  );
  expect(await idsOf(`/api/tasks/${task.id}/action-items`)).toEqual([first, second]);
});

test('finishing the task doesn’t finish the action item', async () => {
  await db.task.update({ where: { id: task.id }, data: { status: 'done' } });
  expect(actionOf(await call({ url: `/api/action-items/${first}` })).status).toBe('open');
});

test('a deleted task is no task: the link reads as cleared', async () => {
  await db.task.update({ where: { id: task.id }, data: { deletedAt: new Date() } });
  expect(actionOf(await call({ url: `/api/action-items/${first}` })).taskId).toBeNull();
  expectError(await call({ url: `/api/tasks/${task.id}/action-items` }), 404, 'not_found');
  const relink = await call({
    method: 'PATCH',
    url: `/api/action-items/${first}`,
    payload: { taskId: task.id },
  });
  expectError(relink, 400, 'bad_request');
});

test('deletes one, and its task stays', async () => {
  const url = `/api/action-items/${second}`;
  expectError(await call({ method: 'DELETE', url, as: { run: runToken } }), 403, 'forbidden');
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(204);
  expectError(await call({ url }), 404, 'not_found');
  expect(await db.task.count({ where: { id: task.id } })).toBe(1);
});
