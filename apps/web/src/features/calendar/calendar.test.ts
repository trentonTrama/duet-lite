import type {
  ActionItem,
  Attendee,
  CalendarSync,
  Document,
  Meeting,
  Person,
} from '@duet-lite/contract/types';
import { describe, expect, it } from 'vitest';
import { hourRange, lanes } from './components/WeekGrid.tsx';
import { addDays, fromNow, parseYmd, weekStart, ymd } from './dates.ts';
import { calendarSearch, inWeek, weekSearch } from './useCalendar.ts';
import { byOwner } from './meeting/actions/owners.ts';
import { timeBudget } from './meeting/agenda/AgendaView.tsx';
import { latestByKind } from './meeting/MeetingDocs.tsx';
import { artifactHref, meetingSearch, meetingTabs } from './meeting/meetingSearch.ts';
import { phase, relative } from './meeting/when.ts';
import { isStale, lastSynced } from './useSync.ts';

// Local times, so the tests hold in any time zone.
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();

const meeting = (id: number, startsAt: string, endsAt: string): Meeting => ({
  id,
  seriesId: null,
  title: `Meeting ${id}`,
  startsAt,
  endsAt,
  projectId: null,
  description: null,
  location: null,
  joinUrl: null,
  suggestedProjectId: null,
  isAllDay: false,
  isCancelled: false,
  source: 'manual',
  calendarEventId: null,
  organizer: null,
  attendees: [],
  recording: null,
  isUnread: false,
  activeRunId: null,
  createdAt: at(1, 9),
  updatedAt: at(1, 9),
});

describe('weeks', () => {
  it('start on Monday, at midnight', () => {
    // Saturday 12 December 2026 is in the week of Monday the 7th; so is Monday itself.
    expect(ymd(weekStart(new Date(2026, 11, 12, 15)))).toBe('2026-12-07');
    expect(ymd(weekStart(new Date(2026, 11, 7, 0, 0)))).toBe('2026-12-07');
    // Sunday is the end of the week, not the start of the next.
    expect(ymd(weekStart(new Date(2026, 11, 13, 23)))).toBe('2026-12-07');
    expect(weekStart(new Date(2026, 11, 9, 15)).getHours()).toBe(0);
  });

  it('cross months and years', () => {
    expect(ymd(addDays(new Date(2026, 11, 28), 7))).toBe('2027-01-04');
  });

  it('are read back from the address, or not at all', () => {
    expect(parseYmd('2026-12-07')?.getDate()).toBe(7);
    expect(parseYmd('next week')).toBeNull();
    expect(parseYmd('2026-12-7')).toBeNull();
  });
});

describe('the calendar’s address', () => {
  it('keeps a week, as its Monday', () => {
    expect(calendarSearch({ w: '2026-12-09' })).toEqual({ w: '2026-12-07' });
  });

  it('drops what it doesn’t know', () => {
    expect(calendarSearch({ w: 'soon', project: 'ACME', series: -1, other: 1 })).toEqual({});
  });

  it('filters by one thing at a time: a series before a project', () => {
    expect(calendarSearch({ project: 3 })).toEqual({ project: 3 });
    expect(calendarSearch({ project: 3, series: 1 })).toEqual({ series: 1 });
  });

  it('leaves this week out, so today’s address stays #/c', () => {
    expect(weekSearch(new Date()).w).toBeUndefined();
    expect(weekSearch(new Date(2020, 0, 8)).w).toBe('2020-01-06');
    expect(weekSearch(new Date(2020, 0, 8), { series: 1 })).toEqual({ series: 1, w: '2020-01-06' });
  });
});

describe('the week grid', () => {
  it('shows only the week’s meetings', () => {
    const week = new Date(2026, 11, 7);
    const meetings = [
      meeting(1, at(6, 23), at(7, 0)),
      meeting(2, at(7, 0), at(7, 1)),
      meeting(3, at(13, 23), at(14, 0)),
      meeting(4, at(14, 0), at(14, 1)),
    ];
    expect(inWeek(meetings, week).map((m) => m.id)).toEqual([2, 3]);
  });

  it('runs from 8 to 18, wider for a meeting outside that', () => {
    expect(hourRange([])).toEqual([8, 18]);
    expect(hourRange([meeting(1, at(8, 7, 30), at(8, 8))])).toEqual([7, 18]);
    expect(hourRange([meeting(1, at(8, 18), at(8, 19, 15))])).toEqual([8, 20]);
    // Past midnight, it runs to the end of the day.
    expect(hourRange([meeting(1, at(8, 23), at(9, 1))])).toEqual([8, 24]);
  });

  it('puts meetings that overlap side by side, and reuses a lane once it’s free', () => {
    const placed = lanes([
      meeting(1, at(8, 9), at(8, 10)),
      meeting(2, at(8, 9, 30), at(8, 10, 30)),
      meeting(3, at(8, 10), at(8, 11)),
      meeting(4, at(8, 15), at(8, 16)),
    ]);
    expect([1, 2, 3].map((id) => placed.get(id))).toEqual([
      { lane: 0, of: 2 },
      { lane: 1, of: 2 },
      { lane: 0, of: 2 },
    ]);
    // Overlapping nothing, it keeps the whole width.
    expect(placed.get(4)).toEqual({ lane: 0, of: 1 });
  });

  it('compares times, not how they’re written', () => {
    const placed = lanes([
      meeting(1, '2026-12-08T15:00:00Z', '2026-12-08T16:00:00Z'),
      meeting(2, '2026-12-08T10:30:00-05:00', '2026-12-08T11:30:00-05:00'),
    ]);
    expect(placed.get(2)).toEqual({ lane: 1, of: 2 });
  });
});
describe('how long ago', () => {
  const now = new Date(2026, 11, 12, 12);
  it('says it in the largest unit', () => {
    expect(fromNow(new Date(2026, 11, 12, 9), now)).toBe('3 hours ago');
    expect(fromNow(new Date(2026, 11, 12, 11, 58), now)).toBe('2 minutes ago');
    expect(fromNow(new Date(2026, 11, 12, 11, 59, 40), now)).toBe('just now');
  });
});

describe('syncing a week', () => {
  const week = new Date(2026, 11, 7);
  const sync = (from: Date, to: Date, status: CalendarSync['status'], finishedAt: string | null) =>
    ({
      id: 1,
      from: from.toISOString(),
      to: to.toISOString(),
      status,
      activity: null,
      summary: null,
      error: null,
      createdAt: '2026-12-11T08:00:00Z',
      finishedAt,
    }) as CalendarSync;

  it('counts only a finished sync that read the whole week', () => {
    const done = sync(week, addDays(week, 7), 'done', '2026-12-11T08:01:00Z');
    expect(lastSynced([done], week)).toBe(done);
    expect(lastSynced([sync(week, addDays(week, 6), 'done', null)], week)).toBeUndefined();
    expect(lastSynced([sync(week, addDays(week, 7), 'failed', null)], week)).toBeUndefined();
  });

  it('syncs again on opening once the setting’s minutes have passed, and never at 0', () => {
    const done = sync(week, addDays(week, 7), 'done', '2026-12-11T08:00:00Z');
    expect(isStale(done, 60, Date.parse('2026-12-11T08:30:00Z'))).toBe(false);
    expect(isStale(done, 60, Date.parse('2026-12-11T09:30:00Z'))).toBe(true);
    expect(isStale(undefined, 60)).toBe(true);
    expect(isStale(undefined, 0)).toBe(false);
  });
});

describe('where a meeting stands', () => {
  const m = meeting(1, at(8, 10), at(8, 10, 30));
  it('is before, during or after, in today’s words', () => {
    expect(phase(m, new Date(2026, 11, 8, 8))).toBe('before');
    expect(relative(m, new Date(2026, 11, 8, 8))).toBe('in 2 hours');
    expect(phase(m, new Date(2026, 11, 8, 10, 10))).toBe('during');
    expect(relative(m, new Date(2026, 11, 8, 10, 10))).toBe('happening now');
    // It ends as the clock reaches its end.
    expect(phase(m, new Date(2026, 11, 8, 10, 30))).toBe('after');
    expect(relative(m, new Date(2026, 11, 11, 10, 30))).toBe('ended 3 days ago');
  });
});

describe('a meeting’s documents', () => {
  const doc = (id: number, kind: Document['kind'], updatedAt: string): Document => ({
    id,
    taskId: null,
    meetingId: 1,
    conversationId: null,
    kind,
    name: `${kind}-${String(id)}.md`,
    mediaType: 'text/markdown',
    size: 10,
    isText: true,
    createdAt: updatedAt,
    updatedAt,
  });

  it('keeps the newest of each kind, in today’s order, and leaves out the rest', () => {
    const found = latestByKind([
      doc(1, 'transcript', at(8, 11)),
      doc(2, 'summary', at(8, 12)),
      doc(3, 'transcript', at(9, 9)),
      doc(4, 'artifact', at(9, 10)),
      doc(5, 'prep', at(7, 9)),
    ]);
    expect([...found.keys()]).toEqual(['prep', 'summary', 'transcript']);
    expect(found.get('transcript')?.id).toBe(3);
  });
});

describe('an agenda’s time', () => {
  const m = meeting(1, at(8, 10), at(8, 10, 30));

  it('sets the items’ minutes against the meeting’s, and says by how much it runs over', () => {
    expect(timeBudget([15, 10, null], m)).toBe('25 of 30 minutes');
    expect(timeBudget([20, 15], m)).toBe('35 of 30 minutes: 5 over');
    expect(timeBudget([null], m)).toBeNull();
  });
});

describe('a meeting’s tabs', () => {
  it('lead with the summary and action items once it’s over and has a summary', () => {
    expect(meetingTabs(['prep', 'summary', 'transcript'], true)).toEqual([
      'summary',
      'action-items',
      'agenda',
      'prep',
      'transcript',
      'conversations',
      'artifacts',
    ]);
  });

  it('lead with the agenda before that', () => {
    expect(meetingTabs(['prep'], false)).toEqual([
      'agenda',
      'prep',
      'action-items',
      'conversations',
      'artifacts',
    ]);
    expect(meetingTabs(['prep'], true)[0]).toBe('agenda');
    expect(meetingTabs(['summary'], false)[0]).toBe('agenda');
  });

  it('always have the conversations', () => {
    expect(meetingTabs([], true)).toContain('conversations');
    expect(meetingTabs([], false)).toContain('conversations');
  });
});

describe('action items by owner', () => {
  const person = (name: string, email: string, isSelf = false): Attendee => ({
    name,
    email,
    isSelf,
    response: null,
  });
  const item = (id: number, owner: string | null) => ({ id, owner }) as ActionItem;
  const groups = (owners: (string | null)[], attendees: Attendee[]) =>
    byOwner(
      owners.map((owner, i) => item(i + 1, owner)),
      attendees,
    ).map((g) => [g.isMe ? 'You' : g.name, g.items.map((i) => i.id)]);
  const alex = person('Alex Kim', 'alex@example.com', true);
  const sam = person('Sam Ortiz', 'sam@example.com');

  it('puts the user first, other people by name, and nobody’s last', () => {
    expect(groups([null, 'Sam Ortiz', 'Dana', 'Alex Kim', ' '], [alex, sam])).toEqual([
      ['You', [4]],
      ['Dana', [3]],
      ['Sam Ortiz', [2]],
      [null, [1, 5]],
    ]);
  });

  it('knows a person by full name, first name, email or “me”', () => {
    expect(
      groups(
        ['sam', 'Sam  Ortiz', 'SAM@example.com', 'alex', 'me', 'alex@example.com'],
        [alex, sam],
      ),
    ).toEqual([
      ['You', [4, 5, 6]],
      ['Sam Ortiz', [1, 2, 3]],
    ]);
  });

  it('doesn’t guess between two people with the same first name', () => {
    expect(
      groups(['Sam', 'Sam Ortiz', 'Sam Reed'], [alex, sam, person('Sam Reed', 'reed@example.com')]),
    ).toEqual([
      ['Sam', [1]],
      ['Sam Ortiz', [2]],
      ['Sam Reed', [3]],
    ]);
  });

  it('knows “me” at a meeting with no attendees, as one added by hand', () => {
    expect(groups(['Priya', 'me'], [])).toEqual([
      ['You', [2]],
      ['Priya', [1]],
    ]);
  });

  it('puts an item with the person the server found under them, with their page', () => {
    const samPerson = { id: 7, name: 'Sam Ortiz', email: 'sam@example.com' } as Person;
    const dana = { id: 8, name: 'Dana Reyes', email: null } as Person;
    const items = [
      { id: 1, owner: 'Sam', personId: null },
      { id: 2, owner: 'S. Ortiz', personId: 7 },
      { id: 3, owner: 'the venue lady', personId: 8 },
      { id: 4, owner: 'me', personId: null },
    ] as ActionItem[];
    expect(
      byOwner(items, [alex, sam], [samPerson, dana]).map((g) => [
        g.name,
        g.personId,
        g.items.map((i) => i.id),
      ]),
    ).toEqual([
      ['me', null, [4]],
      ['Dana Reyes', 8, [3]],
      ['Sam Ortiz', 7, [1, 2]],
    ]);
  });
});

describe('a meeting’s address', () => {
  it('keeps the calendar’s search, a known tab, and an artifact only on its tab', () => {
    expect(meetingSearch({ w: '2026-12-09', tab: 'artifacts', a: 'notes.md' })).toEqual({
      w: '2026-12-07',
      tab: 'artifacts',
      a: 'notes.md',
    });
    expect(meetingSearch({ tab: 'thread', a: 'notes.md' })).toEqual({});
    expect(meetingSearch({ tab: 'summary', a: 'notes.md' })).toEqual({ tab: 'summary' });
  });

  it('keeps a thread only on the Conversations tab, and only a number', () => {
    expect(meetingSearch({ tab: 'conversations', thread: 4 })).toEqual({
      tab: 'conversations',
      thread: 4,
    });
    expect(meetingSearch({ tab: 'conversations', thread: 'x' })).toEqual({ tab: 'conversations' });
    expect(meetingSearch({ tab: 'agenda', thread: 4 })).toEqual({ tab: 'agenda' });
  });

  it('reads a name the router took for a number as a name', () => {
    expect(meetingSearch({ tab: 'artifacts', a: 2024 })).toEqual({ tab: 'artifacts', a: '2024' });
  });

  it('writes an artifact’s address that reads back the same', () => {
    expect(artifactHref(7, { series: 2 }, 'notes/a b+c.md')).toBe(
      '#/c/7?series=2&tab=artifacts&a=notes%2Fa%20b%2Bc.md',
    );
    expect(artifactHref(7, {}, null)).toBe('#/c/7?tab=artifacts');
  });
});
