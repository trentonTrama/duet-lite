import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { noAutoSync } from './calendar-fixtures.ts';

// The mock's meetings are in the week of Monday 7 December 2026, in New York's afternoon.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});

test('the calendar shows this week’s meetings on a time grid, and passes axe', async ({ page }) => {
  await page.goto('/#/c');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await expect(main.getByText('Week of 7 December')).toBeVisible();
  const tuesday = main.getByRole('region', { name: 'Tuesday 8 December' });
  await expect(tuesday.getByRole('link', { name: /Offsite planning\s*10:00–10:30/ })).toBeVisible();
  await expect(
    main.getByRole('region', { name: 'Thursday 10 December' }).getByRole('link', {
      name: /Coffee with Priya/,
    }),
  ).toBeVisible();
  // The next week's meeting isn't on this one.
  await expect(main.getByRole('link', { name: /Offsite planning/ })).toHaveCount(1);
  const results = await new AxeBuilder({ page }).include('main').analyze();
  expect(results.violations).toEqual([]);
});

test('a meeting opens its page, keeping the week in the address', async ({ page }) => {
  await page.goto('/#/c?w=2026-12-14');
  const main = page.getByRole('main');
  await expect(main.getByText('Week of 14 December')).toBeVisible();
  await main.getByRole('link', { name: /Offsite planning/ }).click();
  await expect(page).toHaveURL(/#\/c\/2\?w=2026-12-14$/);
});

test('a series shows one week of its meetings, with arrows to move it', async ({ page }) => {
  await page.goto('/#/c?series=1&w=2026-12-07');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Offsite planning' })).toBeVisible();
  await expect(main.getByRole('link', { name: /Offsite planning/ })).toHaveCount(1);
  await expect(main.getByRole('link', { name: /Coffee with Priya/ })).toHaveCount(0);
  await main.getByRole('link', { name: 'Next week' }).click();
  await expect(main.getByText('Week of 14 December')).toBeVisible();
  await expect(page).toHaveURL(/series=1/);
});

test('a week with no meetings says so', async ({ page }) => {
  await page.goto('/#/c?w=2027-03-01');
  await expect(page.getByRole('main').getByRole('status')).toHaveText('No meetings this week.');
});

test('meetings that can’t be loaded say so, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/meetings?*', (route) =>
    fail
      ? route.fulfill({ status: 500, json: { error: { code: 'x', message: 'x' } } })
      : route.fallback(),
  );
  await page.goto('/#/c');
  const main = page.getByRole('main');
  await expect(main.getByText('Couldn’t load the meetings.')).toBeVisible({ timeout: 15_000 });
  fail = false;
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByRole('link', { name: /Coffee with Priya/ })).toBeVisible();
});

test('every all-day meeting shows along the top of its day', async ({ page }) => {
  const allDay = (id: number, title: string) => ({
    id,
    seriesId: null,
    title,
    startsAt: '2026-12-09T05:00:00Z',
    endsAt: '2026-12-10T05:00:00Z',
    projectId: null,
    description: null,
    location: null,
    joinUrl: null,
    suggestedProjectId: null,
    isAllDay: true,
    isCancelled: false,
    source: 'calendar',
    calendarEventId: null,
    organizer: null,
    attendees: [],
    recording: null,
    isUnread: false,
    activeRunId: null,
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
  });
  await page.route('**/api/meetings?*', (route) =>
    route.fulfill({ json: [allDay(91, 'Team offsite'), allDay(92, 'Office closed')] }),
  );
  await page.goto('/#/c');
  const wednesday = page.getByRole('main').getByRole('region', { name: 'Wednesday 9 December' });
  await expect(wednesday.getByRole('link', { name: /Team offsite/ })).toBeVisible();
  await expect(wednesday.getByRole('link', { name: /Office closed/ })).toBeVisible();
});
