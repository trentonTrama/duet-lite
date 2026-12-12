// Agendas and agenda items: one agenda per meeting, items in order with no gaps, and runs kept to their own meeting.
import { expect, test } from 'vitest';
import { zAgenda, zAgendaItem } from '@duet-lite/contract/zod';
import { expectError, testApi } from './api.ts';

const { db, tokens, sent, call } = await testApi();

const at = new Date('2027-03-01T10:00:00Z');
const meeting = await db.meeting.create({ data: { title: 'Roadmap review', startsAt: at } });
const otherMeeting = await db.meeting.create({ data: { title: 'Hiring sync', startsAt: at } });
const agent = await db.agent.create({ data: { handle: 'planner' } });
const run = await db.run.create({
  data: { agentId: agent.id, meetingId: meeting.id, kind: 'agenda' },
});
const otherRun = await db.run.create({
  data: { agentId: agent.id, meetingId: otherMeeting.id, kind: 'agenda' },
});
const runToken = tokens.startRun(run.id);
const otherRunToken = tokens.startRun(otherRun.id);

const agendaUrl = `/api/meetings/${meeting.id}/agendas`;
let agendaId = 0;

async function addItem(body: Record<string, unknown>) {
  const response = await call({
    method: 'POST',
    url: `/api/agendas/${agendaId}/agenda-items`,
    payload: body,
  });
  expect(response.statusCode).toBe(201);
  return zAgendaItem.parse(response.json());
}

async function order() {
  const items = zAgendaItem
    .array()
    .parse((await call({ url: `/api/agendas/${agendaId}/agenda-items` })).json());
  return items.map((item) => [item.title, item.position]);
}

test('a meeting starts with no agenda, and gets at most one', async () => {
  expect((await call({ url: agendaUrl, as: 'anyone' })).json()).toEqual([]);
  const response = await call({
    method: 'POST',
    url: agendaUrl,
    payload: { goal: 'Agree the Q2 plan.' },
    as: { run: runToken },
  });
  expect(response.statusCode).toBe(201);
  const agenda = zAgenda.parse(response.json());
  agendaId = agenda.id;
  expect(agenda).toMatchObject({ meetingId: meeting.id, goal: 'Agree the Q2 plan.' });
  expect(zAgenda.array().parse((await call({ url: agendaUrl })).json())).toHaveLength(1);
  expectError(await call({ method: 'POST', url: agendaUrl, payload: {} }), 409, 'conflict');
  expect(sent).toContainEqual(
    expect.objectContaining({ resource: 'agenda', id: agendaId, meetingId: meeting.id }),
  );
});

test('a run may only add to the meeting it works on', async () => {
  const other = `/api/meetings/${otherMeeting.id}/agendas`;
  expectError(
    await call({ method: 'POST', url: other, payload: {}, as: { run: runToken } }),
    403,
    'forbidden',
  );
  const item = { title: 'Sneaky' };
  const url = `/api/agendas/${agendaId}/agenda-items`;
  expectError(
    await call({ method: 'POST', url, payload: item, as: { run: otherRunToken } }),
    403,
    'forbidden',
  );
  expectError(await call({ method: 'POST', url, payload: item, as: 'anyone' }), 403, 'forbidden');
});

test('only the app changes or deletes an agenda', async () => {
  const url = `/api/agendas/${agendaId}`;
  const goal = { goal: 'Agree the Q2 plan and owners.' };
  expectError(
    await call({ method: 'PATCH', url, payload: goal, as: { run: runToken } }),
    403,
    'forbidden',
  );
  const changed = zAgenda.parse((await call({ method: 'PATCH', url, payload: goal })).json());
  expect(changed.goal).toBe('Agree the Q2 plan and owners.');
});

test('adds items at the end, or at a place, keeping them numbered from 1', async () => {
  await addItem({ title: 'Wins', minutes: 5 });
  await addItem({ title: 'Risks' });
  await addItem({ title: 'Plan', position: 2, notes: 'See the doc.' });
  await addItem({ title: 'Way past the end', position: 99 });
  expect(await order()).toEqual([
    ['Wins', 1],
    ['Plan', 2],
    ['Risks', 3],
    ['Way past the end', 4],
  ]);
  // Risks moved down when Plan went in before it, so the app hears about it too.
  const risks = await db.agendaItem.findFirstOrThrow({ where: { title: 'Risks' } });
  expect(sent).toContainEqual(
    expect.objectContaining({ change: 'updated', resource: 'agenda-item', id: risks.id }),
  );
});

test('a run changes items of its own meeting', async () => {
  const items = zAgendaItem
    .array()
    .parse((await call({ url: `/api/agendas/${agendaId}/agenda-items` })).json());
  const wins = items[0];
  const url = `/api/agenda-items/${wins?.id ?? 0}`;
  const done = await call({
    method: 'PATCH',
    url,
    payload: { isDone: true },
    as: { run: runToken },
  });
  expect(zAgendaItem.parse(done.json())).toMatchObject({
    isDone: true,
    title: 'Wins',
    position: 1,
  });
  const other = await call({
    method: 'PATCH',
    url,
    payload: { isDone: false },
    as: { run: otherRunToken },
  });
  expectError(other, 403, 'forbidden');
});

test('moves an item, and the rest close up', async () => {
  const items = zAgendaItem
    .array()
    .parse((await call({ url: `/api/agendas/${agendaId}/agenda-items` })).json());
  const [wins, , , last] = items;
  await call({
    method: 'PATCH',
    url: `/api/agenda-items/${wins?.id ?? 0}`,
    payload: { position: 3 },
  });
  expect(await order()).toEqual([
    ['Plan', 1],
    ['Risks', 2],
    ['Wins', 3],
    ['Way past the end', 4],
  ]);
  await call({
    method: 'PATCH',
    url: `/api/agenda-items/${last?.id ?? 0}`,
    payload: { position: 1, title: 'Intro' },
  });
  expect(await order()).toEqual([
    ['Intro', 1],
    ['Plan', 2],
    ['Risks', 3],
    ['Wins', 4],
  ]);
});

test('deletes an item and closes the gap; its action items stay with the agenda', async () => {
  const items = zAgendaItem
    .array()
    .parse((await call({ url: `/api/agendas/${agendaId}/agenda-items` })).json());
  const plan = items[1];
  const action = await db.actionItem.create({
    data: { agendaId, agendaItemId: plan?.id ?? 0, title: 'Send the plan' },
  });
  const url = `/api/agenda-items/${plan?.id ?? 0}`;
  expectError(await call({ method: 'DELETE', url, as: { run: runToken } }), 403, 'forbidden');
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(204);
  expect(await order()).toEqual([
    ['Intro', 1],
    ['Risks', 2],
    ['Wins', 3],
  ]);
  expect(await db.actionItem.findUnique({ where: { id: action.id } })).toMatchObject({
    agendaId,
    agendaItemId: null,
  });
  expectError(await call({ url }), 404, 'not_found');
});

test('refuses to delete an agenda with action items, then deletes it with its items', async () => {
  const url = `/api/agendas/${agendaId}`;
  expectError(await call({ method: 'DELETE', url }), 409, 'conflict');
  await db.actionItem.deleteMany({ where: { agendaId } });
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(204);
  expect(await db.agendaItem.count({ where: { agendaId } })).toBe(0);
  expectError(await call({ url }), 404, 'not_found');
  expect((await call({ url: agendaUrl })).json()).toEqual([]);
});

test('404s what isn’t there', async () => {
  expectError(await call({ url: '/api/meetings/999/agendas' }), 404, 'not_found');
  expectError(
    await call({ method: 'POST', url: '/api/meetings/999/agendas', payload: {} }),
    404,
    'not_found',
  );
  expectError(await call({ url: '/api/agendas/999/agenda-items' }), 404, 'not_found');
  expectError(
    await call({ method: 'POST', url: '/api/agendas/999/agenda-items', payload: { title: 'x' } }),
    404,
    'not_found',
  );
  expectError(
    await call({ method: 'PATCH', url: '/api/agenda-items/999', payload: {} }),
    404,
    'not_found',
  );
});
