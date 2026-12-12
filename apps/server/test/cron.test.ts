// Cron, in local time: the dates here are made in local time too, so the tests pass in any time zone.
import { expect, test } from 'vitest';
import { describeCron, readCron } from '../src/modules/schedules/cron.ts';

// Friday 11 December 2026, 10:15.
const friday = new Date(2026, 11, 11, 10, 15);
const next = (expression: string, count = 3) => readCron(expression, friday, count).next;

test('finds the next times, strictly after now', () => {
  expect(next('0 9 * * 1')).toEqual([
    new Date(2026, 11, 14, 9, 0),
    new Date(2026, 11, 21, 9, 0),
    new Date(2026, 11, 28, 9, 0),
  ]);
  expect(next('15 10 * * *', 1)).toEqual([new Date(2026, 11, 12, 10, 15)]);
  expect(next('*/20 * * * *')).toEqual([
    new Date(2026, 11, 11, 10, 20),
    new Date(2026, 11, 11, 10, 40),
    new Date(2026, 11, 11, 11, 0),
  ]);
  expect(next('30 8 * * MON-FRI', 2)).toEqual([
    new Date(2026, 11, 14, 8, 30),
    new Date(2026, 11, 15, 8, 30),
  ]);
  expect(next('0 0 29 2 *', 1)).toEqual([new Date(2028, 1, 29, 0, 0)]);
});

test('either day field may match when both are set, and Sunday is 0 or 7', () => {
  // The 13th, or any Sunday.
  expect(next('0 12 13 * 0', 2)).toEqual([new Date(2026, 11, 13, 12), new Date(2026, 11, 20, 12)]);
  expect(next('0 12 * * 7', 1)).toEqual(next('0 12 * * SUN', 1));
});

test('says what is wrong with an expression, without throwing', () => {
  for (const [expression, error] of [
    ['0 9 * *', /five fields/],
    ['61 9 * * *', /minute can’t be “61”/],
    ['0 9 * * FUNDAY', /day of week/],
    ['0 9-5 * * *', /backwards/],
    ['*/0 * * * *', /step/],
    ['0 9 30 2 *', /never happens/],
    ['1-2-3 * * * *', /range/],
  ] as const) {
    const read = readCron(expression, friday);
    expect(read.error, expression).toMatch(error);
    expect(read.next).toEqual([]);
    expect(read.description).toBeNull();
  }
});

test('says the common shapes in words', () => {
  expect(describeCron('0 9 * * 1')).toBe('Every Monday at 9:00 AM');
  expect(describeCron('30 8 * * 1-5')).toBe('Every weekday at 8:30 AM');
  expect(describeCron('0 16 * * 5')).toBe('Every Friday at 4:00 PM');
  expect(describeCron('0 0 * * *')).toBe('Every day at 12:00 AM');
  expect(describeCron('*/15 * * * *')).toBe('Every 15 minutes');
  expect(describeCron('5 * * * *')).toBe('Every hour at :05');
  expect(describeCron('0 9 1 * *')).toBe('Every month on day 1 at 9:00 AM');
  expect(describeCron('0 9 1 1 *')).toBe('cron: 0 9 1 1 *');
});

// Only where the clocks change: elsewhere 2:30 on that day exists, and there is nothing to test.
const springForward = new Date(2027, 2, 14, 0, 0);
const isGap = new Date(2027, 2, 14, 2, 30).getHours() !== 2;
test.runIf(isGap)('a time daylight saving skips runs right after the gap, that day', () => {
  const [first] = readCron('30 2 * * *', springForward).next;
  expect(first?.getDate()).toBe(14);
  expect(first?.getHours()).toBe(3);
});
