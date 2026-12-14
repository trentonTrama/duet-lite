// Claude's reply to a calendar sync is untrusted text: what's read from it is checked and cut to size.
import { expect, test } from 'vitest';
import { readCalendarReply } from '../src/modules/meetings/calendar-reply.ts';

const projects = new Map([['BUD', 3]]);
const read = (data: unknown) => readCalendarReply(JSON.stringify(data), projects);

test('null means a source wasn’t read; an empty list means nothing was found', () => {
  expect(read({ calendar: null, recordings: [] })).toEqual({
    events: null,
    recordings: [],
    notes: null,
  });
  expect(read({}).events).toBeNull();
});

test('an event with no id or start is left out, and a bad end lasts half an hour', () => {
  const { events } = read({
    calendar: [
      { title: 'No id', start: '2027-02-02T15:00:00Z' },
      { id: 'no-start', title: 'No start' },
      { id: 'evt-1', start: '2027-02-02T15:00:00Z', end: '2027-02-02T14:00:00Z' },
      'not an event',
    ],
  });
  expect(events).toEqual([
    expect.objectContaining({
      id: 'evt-1',
      title: '(no title)',
      endsAt: new Date('2027-02-02T15:30:00Z'),
      isAllDay: false,
      attendees: [],
      suggestedProjectId: null,
    }),
  ]);
});

test('people are names or emails, and a project is matched by its key', () => {
  const [event] =
    read({
      calendar: [
        {
          id: 'evt-1',
          start: '2027-02-02T15:00:00Z',
          attendees: ['Jordan Park', { email: 'priya@example.com', self: true }, {}],
          project: 'bud',
        },
      ],
    }).events ?? [];
  expect(event?.attendees).toEqual([
    { name: 'Jordan Park', email: null, isSelf: false, response: null },
    { name: null, email: 'priya@example.com', isSelf: true, response: null },
  ]);
  expect(event?.suggestedProjectId).toBe(3);
  expect(
    read({ calendar: [{ id: 'e', start: '2027-02-02T15:00:00Z', project: 'NOPE' }] }).events?.[0]
      ?.suggestedProjectId,
  ).toBeNull();
});

test('a recording keeps its meeting number without spaces', () => {
  const { recordings } = read({
    recordings: [
      { id: 'r1', source: 'zoom', start: '2027-02-03T18:00:00Z', meetingId: '123 456 7890' },
      { source: 'zoom', start: '2027-02-03T18:00:00Z' },
    ],
  });
  expect(recordings).toEqual([
    expect.objectContaining({ source: 'zoom', meetingNumber: '1234567890', hasTranscript: null }),
  ]);
});

test('text around the JSON is ignored, and no JSON at all is an error', () => {
  expect(
    readCalendarReply('Here you go:\n```json\n{"calendar": [], "notes": "ok"}\n```', projects),
  ).toEqual({ events: [], recordings: null, notes: 'ok' });
  expect(() => readCalendarReply('Sorry, no.', projects)).toThrow('no calendar in it');
  expect(() => readCalendarReply('[1, 2]', projects)).toThrow('no calendar in it');
});
