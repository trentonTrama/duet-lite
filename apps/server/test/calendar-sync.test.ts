// Calendar syncs, against a fake calendar: never a real one. The rule that matters most: a sync never overwrites
// what the user chose.
import { expect, test, vi } from 'vitest';
import { zCalendarSync, zMeeting } from '@duet-lite/contract/zod';
import type {
  CalendarEvent,
  CalendarReader,
  CalendarReading,
  CalendarRecording,
} from '../src/modules/meetings/calendar.ts';
import { expectError, testApi } from './api.ts';

class FakeCalendar implements CalendarReader {
  reading: CalendarReading | Error = { events: [], recordings: [], notes: null };
  /** While set, a read waits for it: the sync stays running. */
  hold: Promise<void> | null = null;

  async read(_range: { from: Date; to: Date }, signal: AbortSignal): Promise<CalendarReading> {
    if (this.hold) await this.hold;
    if (signal.aborted) throw new Error('Stopped.');
    if (this.reading instanceof Error) throw this.reading;
    return this.reading;
  }
}

const calendar = new FakeCalendar();
const { db, sent, call } = await testApi({ calendar });
const WEEK = { from: '2027-02-01T00:00:00Z', to: '2027-02-08T00:00:00Z' };
const project = await db.project.create({ data: { key: 'BUD', title: 'Budget' } });

function event(id: string, change: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id,
    title: `Meeting ${id}`,
    startsAt: new Date('2027-02-02T15:00:00Z'),
    endsAt: new Date('2027-02-02T15:30:00Z'),
    isAllDay: false,
    seriesId: null,
    organizer: 'Jordan Park',
    location: null,
    joinUrl: null,
    description: null,
    attendees: [
      { name: 'Jordan Park', email: 'jordan@example.com', isSelf: false, response: null },
    ],
    suggestedProjectId: null,
    ...change,
  };
}

function recording(change: Partial<CalendarRecording> = {}): CalendarRecording {
  return {
    source: 'zoom',
    title: 'Zoom meeting',
    startsAt: new Date('2027-02-03T18:00:00Z'),
    endsAt: new Date('2027-02-03T18:45:00Z'),
    meetingNumber: null,
    hasTranscript: true,
    url: 'https://example.com/rec/1',
    attendees: [],
    ...change,
  };
}

/** Syncs WEEK with what the calendar says, and waits for it to end. */
async function sync(reading: Partial<CalendarReading>) {
  calendar.reading = { events: [], recordings: [], notes: null, ...reading };
  const response = await call({ method: 'POST', url: '/api/calendar-syncs', payload: WEEK });
  expect(response.statusCode).toBe(201);
  const { id } = zCalendarSync.parse(response.json());
  return vi.waitFor(async () => {
    const found = zCalendarSync.parse((await call({ url: `/api/calendar-syncs/${id}` })).json());
    if (found.status === 'running') throw new Error('Still running');
    return found;
  });
}

async function meetingWith(calendarEventId: string) {
  const all = zMeeting.array().parse((await call({ url: '/api/meetings' })).json());
  return all.find((m) => m.calendarEventId === calendarEventId);
}

test('adds what the calendar has, with its series, and says what it found', async () => {
  const weekly = event('evt-a', { seriesId: 'cal-series-1', title: 'Budget review' });
  const done = await sync({ events: [weekly, event('evt-b')] });
  expect(done).toMatchObject({ status: 'done', error: null, activity: null });
  expect(done.summary).toBe('2 new, 0 updated, 0 removed, 0 recordings');
  expect(done.finishedAt).not.toBeNull();

  const meeting = await meetingWith('evt-a');
  expect(meeting).toMatchObject({
    title: 'Budget review',
    source: 'calendar',
    organizer: 'Jordan Park',
  });
  const series = await db.meetingSeries.findUniqueOrThrow({
    where: { id: meeting?.seriesId ?? 0 },
  });
  expect(series.title).toBe('Budget review');
  expect(sent).toContainEqual(expect.objectContaining({ resource: 'meeting', id: meeting?.id }));
  expect(sent).toContainEqual(expect.objectContaining({ resource: 'calendar-sync', id: done.id }));
});

test('a sync never overwrites what the user chose', async () => {
  const meeting = await meetingWith('evt-a');
  const url = `/api/meetings/${meeting?.id ?? 0}`;
  await call({ method: 'PATCH', url, payload: { projectId: project.id } });
  const series = await db.meetingSeries.findFirstOrThrow({
    where: { calendarSeriesId: 'cal-series-1' },
  });
  await call({
    method: 'PATCH',
    url: `/api/meeting-series/${series.id}`,
    payload: { projectId: null },
  });

  const moved = event('evt-a', {
    seriesId: 'cal-series-1',
    title: 'Budget review (moved)',
    startsAt: new Date('2027-02-04T15:00:00Z'),
    endsAt: new Date('2027-02-04T16:00:00Z'),
    suggestedProjectId: 999,
  });
  const done = await sync({ events: [moved, event('evt-b')] });
  expect(done.summary).toBe('0 new, 1 updated, 0 removed, 0 recordings');
  expect(zMeeting.parse((await call({ url })).json())).toMatchObject({
    title: 'Budget review (moved)',
    startsAt: '2027-02-04T15:00:00.000Z',
    projectId: project.id,
    // A guess about a project that isn't there is no guess.
    suggestedProjectId: null,
  });
  const after = await db.meetingSeries.findUniqueOrThrow({ where: { id: series.id } });
  expect(after).toMatchObject({ title: 'Budget review (moved)', projectId: null });
});

test('suggests a project, without filing the meeting under it', async () => {
  await sync({
    events: [
      event('evt-a', { seriesId: 'cal-series-1' }),
      event('evt-b', { suggestedProjectId: project.id }),
    ],
  });
  expect(await meetingWith('evt-b')).toMatchObject({
    suggestedProjectId: project.id,
    projectId: null,
  });
});

test('drops a meeting gone from the calendar, unless there is work on it', async () => {
  // evt-a has the user's project, from the test before: kept. evt-b has nothing: dropped.
  const first = await sync({ events: [event('evt-c'), event('evt-d'), event('evt-e')] });
  expect(first.summary).toBe('3 new, 1 updated, 1 removed, 0 recordings');
  expect(await meetingWith('evt-b')).toBeUndefined();
  const withAgenda = await meetingWith('evt-d');
  await db.agenda.create({ data: { meetingId: withAgenda?.id ?? 0 } });
  const done = await sync({ events: [event('evt-e')] });
  expect(done.summary).toBe('0 new, 1 updated, 1 removed, 0 recordings');
  expect(await meetingWith('evt-c')).toBeUndefined();
  expect(await meetingWith('evt-d')).toMatchObject({ isCancelled: true });
  expect(await meetingWith('evt-a')).toMatchObject({ isCancelled: true, projectId: project.id });

  await sync({ events: [event('evt-d'), event('evt-e')] });
  expect(await meetingWith('evt-d')).toMatchObject({ isCancelled: false });
});

test('leaves meetings alone when the calendar couldn’t be read', async () => {
  const done = await sync({ events: null, notes: 'No calendar connector.' });
  expect(done.status).toBe('failed');
  expect(done.error).toBe('Couldn’t read the calendar.');
  expect(done.summary).toContain('No calendar connector.');
  expect(await meetingWith('evt-e')).toBeDefined();
});

test('attaches a recording to its event, and keeps one with no event as its own meeting', async () => {
  const call42 = event('evt-z', {
    title: 'Vendor call',
    startsAt: new Date('2027-02-03T18:00:00Z'),
    joinUrl: 'https://example.com/j/4242',
  });
  const events = [event('evt-d'), event('evt-e'), call42];
  const matched = recording({ meetingNumber: '4242', startsAt: new Date('2027-02-03T18:05:00Z') });
  const alone = recording({
    title: 'Hallway chat',
    url: 'https://example.com/rec/2',
    startsAt: new Date('2027-02-05T12:00:00Z'),
  });
  await sync({ events, recordings: [matched, alone] });
  expect(await meetingWith('evt-z')).toMatchObject({
    recording: { source: 'zoom', hasTranscript: true, url: 'https://example.com/rec/1' },
  });
  const own = await db.meeting.findMany({ where: { source: 'recording' } });
  expect(own.map((m) => m.syncedTitle)).toEqual(['Hallway chat']);

  // Found again, not added twice; and the event keeps its recording on a sync that doesn't list it.
  await sync({ events, recordings: [alone] });
  expect(await db.meeting.count({ where: { source: 'recording' } })).toBe(1);
  expect((await meetingWith('evt-z'))?.recording).not.toBeNull();
});

test('records a calendar that fails', async () => {
  calendar.reading = new Error('The calendar timed out.');
  const response = await call({ method: 'POST', url: '/api/calendar-syncs', payload: WEEK });
  const { id } = zCalendarSync.parse(response.json());
  const failed = await vi.waitFor(async () => {
    const found = zCalendarSync.parse((await call({ url: `/api/calendar-syncs/${id}` })).json());
    if (found.status === 'running') throw new Error('Still running');
    return found;
  });
  expect(failed).toMatchObject({ status: 'failed', error: 'The calendar timed out.' });
});

test('runs one at a time, and stops when asked, saving nothing it read', async () => {
  let release = () => {};
  calendar.hold = new Promise((resolve) => (release = resolve));
  calendar.reading = { events: [event('evt-stopped')], recordings: [], notes: null };
  const started = zCalendarSync.parse(
    (await call({ method: 'POST', url: '/api/calendar-syncs', payload: WEEK })).json(),
  );
  expect(started).toMatchObject({ status: 'running', activity: 'Reading your calendar…' });
  expectError(
    await call({ method: 'POST', url: '/api/calendar-syncs', payload: WEEK }),
    409,
    'conflict',
  );

  const url = `/api/calendar-syncs/${started.id}`;
  const stopped = await call({ method: 'PATCH', url, payload: { status: 'stopped' } });
  expect(zCalendarSync.parse(stopped.json())).toMatchObject({ status: 'stopped', activity: null });
  expectError(
    await call({ method: 'PATCH', url, payload: { status: 'stopped' } }),
    409,
    'conflict',
  );

  release();
  calendar.hold = null;
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(await meetingWith('evt-stopped')).toBeUndefined();
  expect(zCalendarSync.parse((await call({ url })).json()).status).toBe('stopped');
});

test('ends a sync left running when duet-lite quit, before starting the next', async () => {
  const left = await db.calendarSync.create({
    data: { from: new Date(WEEK.from), to: new Date(WEEK.to), status: 'running' },
  });
  await sync({ events: [event('evt-e')] });
  const found = zCalendarSync.parse((await call({ url: `/api/calendar-syncs/${left.id}` })).json());
  expect(found).toMatchObject({ status: 'failed', error: 'duet-lite closed while it ran.' });
});

test('lists syncs newest first, and refuses a range that’s backwards or over two months', async () => {
  const list = zCalendarSync.array().parse((await call({ url: '/api/calendar-syncs' })).json());
  const created = list.map((s) => s.createdAt);
  expect(created).toEqual([...created].sort().reverse());
  const backwards = { from: WEEK.to, to: WEEK.from };
  expectError(
    await call({ method: 'POST', url: '/api/calendar-syncs', payload: backwards }),
    400,
    'bad_request',
  );
  const long = { from: '2027-01-01T00:00:00Z', to: '2027-03-15T00:00:00Z' };
  expectError(
    await call({ method: 'POST', url: '/api/calendar-syncs', payload: long }),
    400,
    'bad_request',
  );
  expectError(await call({ url: '/api/calendar-syncs/999' }), 404, 'not_found');
  const anyone = await call({
    method: 'POST',
    url: '/api/calendar-syncs',
    payload: WEEK,
    as: 'anyone',
  });
  expectError(anyone, 403, 'forbidden');
});

test('a meeting the sync drops takes its tags with it', async () => {
  await sync({ events: [event('evt-tagged')] });
  const meeting = await meetingWith('evt-tagged');
  const conversation = await db.conversation.create({
    data: { tags: { create: { resource: 'meeting', resourceId: meeting?.id ?? 0 } } },
  });
  sent.splice(0);
  await sync({ events: [] });
  expect(await meetingWith('evt-tagged')).toBeUndefined();
  expect(await db.conversationTag.count({ where: { conversationId: conversation.id } })).toBe(0);
  expect(sent).toContainEqual(
    expect.objectContaining({ resource: 'conversation', change: 'updated', id: conversation.id }),
  );
});
