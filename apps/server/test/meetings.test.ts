// Meetings and meeting series: adding, reading, filing under projects, and what a calendar meeting lets the user change.
import { expect, test } from 'vitest';
import { zMeeting, zMeetingSeries } from '@duet-lite/contract/zod';
import { expectError, testApi } from './api.ts';

const { db, sent, call } = await testApi();

const project = await db.project.create({ data: { key: 'LAKE', title: 'Lake house' } });
const other = await db.project.create({ data: { key: 'OFF', title: 'Offsite' } });
const series = await db.meetingSeries.create({
  data: { title: 'Weekly sync', calendarSeriesId: 'series-weekly' },
});
// As a sync saves them: the calendar's side only.
const fromCalendar = await db.meeting.create({
  data: {
    source: 'calendar',
    calendarEventId: 'evt-weekly-1',
    seriesId: series.id,
    syncedTitle: 'Weekly sync',
    syncedStartsAt: new Date('2027-01-05T15:00:00Z'),
    syncedEndsAt: new Date('2027-01-05T15:30:00Z'),
    syncedJoinUrl: 'https://example.com/join/42',
    organizer: 'Avery Lin',
    attendees: [{ name: 'Avery Lin', email: 'avery@example.com', isSelf: false, response: null }],
  },
});

const meetingOf = (response: { json: () => unknown }) => zMeeting.parse(response.json());
const meetingsOf = (response: { json: () => unknown }) => zMeeting.array().parse(response.json());

async function addMeeting(body: Record<string, unknown>) {
  const response = await call({ method: 'POST', url: '/api/meetings', payload: body });
  expect(response.statusCode).toBe(201);
  return meetingOf(response);
}

test('adds a meeting by hand, ending half an hour after it starts unless it says', async () => {
  const meeting = await addMeeting({ title: 'Walk the site', startsAt: '2027-01-04T10:00:00Z' });
  expect(meeting).toMatchObject({
    title: 'Walk the site',
    startsAt: '2027-01-04T10:00:00.000Z',
    endsAt: '2027-01-04T10:30:00.000Z',
    source: 'manual',
    calendarEventId: null,
    attendees: [],
    recording: null,
    isUnread: false,
    activeRunId: null,
  });
  expect(sent).toContainEqual(expect.objectContaining({ resource: 'meeting', id: meeting.id }));
});

test('refuses a meeting that ends before it starts, or a project that isn’t there', async () => {
  const backwards = {
    title: 'x',
    startsAt: '2027-01-04T10:00:00Z',
    endsAt: '2027-01-04T09:00:00Z',
  };
  expectError(
    await call({ method: 'POST', url: '/api/meetings', payload: backwards }),
    400,
    'bad_request',
  );
  const noProject = { title: 'x', startsAt: '2027-01-04T10:00:00Z', projectId: 999 };
  expectError(
    await call({ method: 'POST', url: '/api/meetings', payload: noProject }),
    400,
    'bad_request',
  );
});

test('only the app may add one', async () => {
  const body = { title: 'x', startsAt: '2027-01-04T10:00:00Z' };
  const response = await call({
    method: 'POST',
    url: '/api/meetings',
    payload: body,
    as: 'anyone',
  });
  expectError(response, 403, 'forbidden');
});

test('shows a calendar meeting as the calendar has it', async () => {
  const meeting = meetingOf(await call({ url: `/api/meetings/${fromCalendar.id}`, as: 'anyone' }));
  expect(meeting).toMatchObject({
    title: 'Weekly sync',
    startsAt: '2027-01-05T15:00:00.000Z',
    joinUrl: 'https://example.com/join/42',
    seriesId: series.id,
    source: 'calendar',
    organizer: 'Avery Lin',
  });
  expectError(await call({ url: '/api/meetings/9999' }), 404, 'not_found');
});

test('lists meetings earliest first, starting in [from, to)', async () => {
  const late = await addMeeting({ title: 'Late', startsAt: '2027-01-06T09:00:00Z' });
  const early = await addMeeting({ title: 'Early', startsAt: '2027-01-05T08:00:00Z' });
  const week = meetingsOf(
    await call({ url: '/api/meetings?from=2027-01-05T00:00:00Z&to=2027-01-06T09:00:00Z' }),
  );
  expect(week.map((m) => m.id)).toEqual([early.id, fromCalendar.id]);
  const all = meetingsOf(await call({ url: '/api/meetings' }));
  const starts = all.map((m) => m.startsAt);
  expect(starts).toEqual([...starts].sort());
  expect(all.map((m) => m.id)).toContain(late.id);
});

test('a calendar meeting only lets the user file it and mark it read', async () => {
  const url = `/api/meetings/${fromCalendar.id}`;
  const retitled = await call({ method: 'PATCH', url, payload: { title: 'Mine now' } });
  expectError(retitled, 409, 'conflict');
  const filed = meetingOf(await call({ method: 'PATCH', url, payload: { projectId: project.id } }));
  expect(filed.projectId).toBe(project.id);
  expect(filed.title).toBe('Weekly sync');
  await call({ method: 'PATCH', url, payload: { projectId: null } });
});

test('changes a meeting added by hand', async () => {
  const meeting = await addMeeting({ title: 'Draft', startsAt: '2027-01-07T10:00:00Z' });
  const url = `/api/meetings/${meeting.id}`;
  const changed = meetingOf(
    await call({
      method: 'PATCH',
      url,
      payload: { title: 'Final', location: 'Room 2', endsAt: '2027-01-07T11:00:00Z' },
    }),
  );
  expect(changed).toMatchObject({
    title: 'Final',
    location: 'Room 2',
    endsAt: '2027-01-07T11:00:00.000Z',
  });
  const backwards = await call({
    method: 'PATCH',
    url,
    payload: { endsAt: '2027-01-07T09:00:00Z' },
  });
  expectError(backwards, 400, 'bad_request');
});

test('is unread while one of its conversations has a message the user hasn’t read', async () => {
  const meeting = await addMeeting({ title: 'Chatty', startsAt: '2027-01-08T10:00:00Z' });
  const url = `/api/meetings/${meeting.id}`;
  await db.conversation.create({
    data: {
      meetingId: meeting.id,
      lastReadAt: new Date('2027-01-01T00:00:00Z'),
      lastMessageAt: new Date('2027-01-02T00:00:00Z'),
    },
  });
  expect(meetingOf(await call({ url })).isUnread).toBe(true);
  const read = meetingOf(await call({ method: 'PATCH', url, payload: { isUnread: false } }));
  expect(read.isUnread).toBe(false);
  const unread = meetingOf(await call({ method: 'PATCH', url, payload: { isUnread: true } }));
  expect(unread.isUnread).toBe(true);
});

test('shows the run working on it now', async () => {
  const meeting = await addMeeting({ title: 'Prepped', startsAt: '2027-01-09T10:00:00Z' });
  const agent = await db.agent.create({ data: { handle: 'prepper' } });
  await db.run.create({
    data: { agentId: agent.id, meetingId: meeting.id, kind: 'prep', status: 'done' },
  });
  const running = await db.run.create({
    data: { agentId: agent.id, meetingId: meeting.id, kind: 'prep', status: 'running' },
  });
  expect(meetingOf(await call({ url: `/api/meetings/${meeting.id}` })).activeRunId).toBe(
    running.id,
  );
});

test('deletes only a meeting added by hand, with its agenda', async () => {
  const meeting = await addMeeting({ title: 'Gone soon', startsAt: '2027-01-10T10:00:00Z' });
  await db.agenda.create({ data: { meetingId: meeting.id, goal: 'Decide' } });
  const response = await call({ method: 'DELETE', url: `/api/meetings/${meeting.id}` });
  expect(response.statusCode).toBe(204);
  expect(await db.agenda.count({ where: { meetingId: meeting.id } })).toBe(0);
  expect(sent).toContainEqual(expect.objectContaining({ change: 'deleted', id: meeting.id }));
  const calendar = await call({ method: 'DELETE', url: `/api/meetings/${fromCalendar.id}` });
  expectError(calendar, 409, 'conflict');
});

test('a series files every meeting in it that has no project of its own', async () => {
  const own = await db.meeting.create({
    data: {
      source: 'calendar',
      calendarEventId: 'evt-weekly-2',
      seriesId: series.id,
      syncedTitle: 'Weekly sync',
      syncedStartsAt: new Date('2027-01-12T15:00:00Z'),
      projectId: other.id,
    },
  });
  const response = await call({
    method: 'PATCH',
    url: `/api/meeting-series/${series.id}`,
    payload: { projectId: project.id },
  });
  expect(zMeetingSeries.parse(response.json()).projectId).toBe(project.id);
  expect(sent).toContainEqual(
    expect.objectContaining({ resource: 'meeting', id: fromCalendar.id }),
  );

  const inSeries = meetingsOf(await call({ url: `/api/meeting-series/${series.id}/meetings` }));
  expect(inSeries.map((m) => [m.id, m.projectId])).toEqual([
    [fromCalendar.id, project.id],
    [own.id, other.id],
  ]);
  const filed = meetingsOf(await call({ url: `/api/projects/${project.id}/meetings` }));
  expect(filed.map((m) => m.id)).toEqual([fromCalendar.id]);
  const otherFiled = meetingsOf(await call({ url: `/api/projects/${other.id}/meetings` }));
  expect(otherFiled.map((m) => m.id)).toEqual([own.id]);
});

test('lists and reads series, and 404s what isn’t there', async () => {
  const list = zMeetingSeries.array().parse((await call({ url: '/api/meeting-series' })).json());
  expect(list.map((s) => s.title)).toEqual(['Weekly sync']);
  expect((await call({ url: `/api/meeting-series/${series.id}` })).statusCode).toBe(200);
  expectError(await call({ url: '/api/meeting-series/999' }), 404, 'not_found');
  expectError(await call({ url: '/api/meeting-series/999/meetings' }), 404, 'not_found');
  expectError(await call({ url: '/api/projects/999/meetings' }), 404, 'not_found');
  const noProject = { projectId: 999 };
  const response = await call({
    method: 'PATCH',
    url: `/api/meeting-series/${series.id}`,
    payload: noProject,
  });
  expectError(response, 400, 'bad_request');
});
