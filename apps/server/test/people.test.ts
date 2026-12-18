// People: added from meetings' attendees by a sync, matched to action items' owners, and listed with their
// meetings, action items and the conversations about them. Invented names only.
import { expect, test } from 'vitest';
import { zActionItem, zConversation, zMeeting, zPerson } from '@duet-lite/contract/zod';
import type { Attendee } from '@duet-lite/contract/types';
import type { CalendarEvent } from '../src/modules/meetings/calendar.ts';
import { applyReading } from '../src/modules/meetings/sync.ts';
import { linkPeopleOnce } from '../src/modules/people/match.ts';
import { expectError, testApi } from './api.ts';

const { db, sent, call } = await testApi();
const RANGE = { from: new Date('2027-05-01T00:00:00Z'), to: new Date('2027-05-08T00:00:00Z') };

const me: Attendee = {
  name: 'Robin Vale',
  email: 'robin@example.com',
  isSelf: true,
  response: null,
};
const jo: Attendee = { name: 'Jo Marsh', email: 'Jo@Example.com', isSelf: false, response: null };
const kai: Attendee = { name: 'Kai Lund', email: 'kai@example.com', isSelf: false, response: null };

function event(id: string, attendees: Attendee[], day = 3): CalendarEvent {
  return {
    id,
    title: `Meeting ${id}`,
    startsAt: new Date(`2027-05-0${String(day)}T15:00:00Z`),
    endsAt: new Date(`2027-05-0${String(day)}T15:30:00Z`),
    isAllDay: false,
    seriesId: null,
    organizer: null,
    location: null,
    joinUrl: null,
    description: null,
    attendees,
    suggestedProjectId: null,
  };
}

// The whole calendar each time: a sync drops a meeting it no longer finds.
const calendar = new Map<string, CalendarEvent>();
const sync = (events: CalendarEvent[]) => {
  for (const e of events) calendar.set(e.id, e);
  return db.$transaction((tx) =>
    applyReading(tx, { events: [...calendar.values()], recordings: [], notes: null }, RANGE),
  );
};

const people = async (url = '/api/people') => zPerson.array().parse((await call({ url })).json());
const meetingOf = async (eventId: string) =>
  (await db.meeting.findUniqueOrThrow({ where: { calendarEventId: eventId } })).id;

test('a sync adds each attendee but the user once, by email, and links them to the meeting', async () => {
  const { changes } = await sync([event('e1', [me, jo, kai]), event('e2', [me, jo], 4)]);
  const found = await people();
  expect(found.map(({ name, email }) => ({ name, email }))).toEqual([
    { name: 'Jo Marsh', email: 'jo@example.com' },
    { name: 'Kai Lund', email: 'kai@example.com' },
  ]);
  expect(changes.filter((c) => c.resource === 'person')).toHaveLength(2);
  expect(found.find((p) => p.name === 'Jo Marsh')).toMatchObject({ meetingCount: 2 });

  // Again, with Kai gone from e1: nobody new, and Kai is no longer in it.
  await sync([event('e1', [me, { ...jo, email: 'jo@example.com' }]), event('e2', [me, jo], 4)]);
  expect(await people()).toHaveLength(2);
  const inE1 = await people(`/api/meetings/${String(await meetingOf('e1'))}/people`);
  expect(inE1.map(({ name }) => name)).toEqual(['Jo Marsh']);
});

test('an attendee with no email is found by name, or added', async () => {
  await sync([
    event('e3', [me, { name: 'jo marsh', email: null, isSelf: false, response: null }], 5),
    event('e4', [me, { name: 'Pat Oduya', email: null, isSelf: false, response: null }], 5),
  ]);
  const found = await people();
  expect(found.map(({ name }) => name)).toEqual(['Jo Marsh', 'Kai Lund', 'Pat Oduya']);
  expect(found[0]).toMatchObject({ meetingCount: 3 });
});

test('an action item finds its owner among the meeting’s people, unless the app chooses', async () => {
  const meetingId = await meetingOf('e1');
  const agenda = await db.agenda.create({ data: { meetingId } });
  const url = `/api/agendas/${String(agenda.id)}/action-items`;
  const add = async (payload: object) =>
    zActionItem.parse((await call({ method: 'POST', url, payload })).json());
  const jo = (await people()).find((p) => p.name === 'Jo Marsh');
  const kai = (await people()).find((p) => p.name === 'Kai Lund');

  expect(await add({ title: 'Send the notes', owner: 'Jo' })).toMatchObject({ personId: jo?.id });
  expect(await add({ title: 'Book a room', owner: 'Jo Marsh' })).toMatchObject({
    personId: jo?.id,
  });
  // The user, and someone who wasn't there, are nobody's.
  expect(await add({ title: 'Read it', owner: 'me' })).toMatchObject({ personId: null });
  expect(await add({ title: 'Approve', owner: 'Robin' })).toMatchObject({ personId: null });
  expect(await add({ title: 'Call back', owner: 'Ezra' })).toMatchObject({ personId: null });
  const chosen = await add({ title: 'Check the budget', owner: 'Jo', personId: kai?.id });
  expect(chosen.personId).toBe(kai?.id);

  // A new owner is found again; a person that isn't there is refused.
  const changed = await call({
    method: 'PATCH',
    url: `/api/action-items/${String(chosen.id)}`,
    payload: { owner: 'Jo Marsh' },
  });
  expect(zActionItem.parse(changed.json()).personId).toBe(jo?.id);
  expectError(
    await call({ method: 'POST', url, payload: { title: 'x', personId: 999 } }),
    400,
    'bad_request',
  );

  const items = zActionItem
    .array()
    .parse((await call({ url: `/api/people/${String(jo?.id)}/action-items` })).json());
  expect(items.map(({ title }) => title)).toEqual([
    'Check the budget',
    'Book a room',
    'Send the notes',
  ]);
  const one = zPerson.parse((await call({ url: `/api/people/${String(jo?.id)}` })).json());
  expect(one).toMatchObject({ openActionItemCount: 3, meetingCount: 3 });
});

test('a sync gives a person to action items whose owner was invited later', async () => {
  const meetingId = await meetingOf('e2');
  const agenda = await db.agenda.create({ data: { meetingId } });
  const item = await db.actionItem.create({
    data: { agendaId: agenda.id, title: 'Draft the plan', owner: 'Kai' },
  });
  const { changes } = await sync([event('e2', [me, jo, kai], 4)]);
  const kaiId = (await people()).find((p) => p.name === 'Kai Lund')?.id;
  expect((await db.actionItem.findUniqueOrThrow({ where: { id: item.id } })).personId).toBe(kaiId);
  expect(changes).toContainEqual(
    expect.objectContaining({ resource: 'action-item', id: item.id, meetingId }),
  );
});

test('lists a person’s meetings, latest first, and the conversations tagged with them', async () => {
  const jo = (await people()).find((p) => p.name === 'Jo Marsh');
  const meetings = zMeeting
    .array()
    .parse((await call({ url: `/api/people/${String(jo?.id)}/meetings` })).json());
  expect(meetings.map(({ title }) => title)).toEqual(['Meeting e3', 'Meeting e2', 'Meeting e1']);

  const started = await call({
    method: 'POST',
    url: '/api/conversations',
    payload: { title: 'How to ask Jo', tags: [{ resource: 'person', resourceId: jo?.id }] },
  });
  expect(started.statusCode).toBe(201);
  const about = zConversation
    .array()
    .parse((await call({ url: `/api/people/${String(jo?.id)}/conversations` })).json());
  expect(about.map(({ title }) => title)).toEqual(['How to ask Jo']);
  expectError(
    await call({
      method: 'POST',
      url: '/api/conversations',
      payload: { tags: [{ resource: 'person', resourceId: 999 }] },
    }),
    400,
    'bad_request',
  );
});

test('the app adds and changes people; one email each; only the app may', async () => {
  const added = await call({
    method: 'POST',
    url: '/api/people',
    payload: { name: '  Lee Park ', email: 'LEE@example.com' },
  });
  expect(added.statusCode).toBe(201);
  const lee = zPerson.parse(added.json());
  expect(lee).toMatchObject({ name: 'Lee Park', email: 'lee@example.com', meetingCount: 0 });
  expect(sent).toContainEqual(expect.objectContaining({ resource: 'person', id: lee.id }));

  expectError(
    await call({
      method: 'POST',
      url: '/api/people',
      payload: { name: 'Other', email: 'lee@example.com' },
    }),
    409,
    'conflict',
  );
  expectError(
    await call({ method: 'POST', url: '/api/people', payload: { name: 'X' }, as: 'anyone' }),
    403,
    'forbidden',
  );
  const changed = await call({
    method: 'PATCH',
    url: `/api/people/${String(lee.id)}`,
    payload: { notes: 'Prefers mornings.' },
  });
  expect(zPerson.parse(changed.json())).toMatchObject({ notes: 'Prefers mornings.' });
  expect((await people('/api/people?search=PARK')).map(({ name }) => name)).toEqual(['Lee Park']);
});

test('deleting a person keeps their action items’ owner and drops the tag', async () => {
  const jo = (await people()).find((p) => p.name === 'Jo Marsh');
  const id = String(jo?.id);
  expect((await call({ method: 'DELETE', url: `/api/people/${id}` })).statusCode).toBe(204);
  expectError(await call({ url: `/api/people/${id}` }), 404, 'not_found');
  const items = await db.actionItem.findMany({ where: { owner: 'Jo' } });
  expect(items.length).toBeGreaterThan(0);
  expect(items.every((item) => item.personId === null)).toBe(true);
  expect(await db.conversationTag.count({ where: { resource: 'person' } })).toBe(0);
});

test('people are added once for meetings from before there were people', async () => {
  const meeting = await db.meeting.create({
    data: {
      title: 'Old one',
      attendees: [me, { name: 'Sky Ito', email: 'sky@example.com', isSelf: false, response: null }],
    },
  });
  await db.settings.upsert({ where: { id: 1 }, create: {}, update: { arePeopleLinked: false } });
  await linkPeopleOnce(db);
  const sky = (await people()).find((p) => p.name === 'Sky Ito');
  expect(sky).toBeDefined();
  expect(await db.meetingPerson.count({ where: { meetingId: meeting.id } })).toBe(1);

  // Deleted, it isn't added back on the next start.
  await call({ method: 'DELETE', url: `/api/people/${String(sky?.id)}` });
  await linkPeopleOnce(db);
  expect((await people()).some((p) => p.name === 'Sky Ito')).toBe(false);
});
