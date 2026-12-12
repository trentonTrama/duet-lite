import type { Meeting } from '@duet-lite/contract/types';
import { describe, expect, it } from 'vitest';
import { hourRange, lanes } from './components/WeekGrid.tsx';
import { addDays, parseYmd, weekStart, ymd } from './dates.ts';
import { calendarSearch, inWeek, weekSearch } from './useCalendar.ts';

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
