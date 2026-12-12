import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { noAutoSync } from './calendar-fixtures.ts';

// The mock's meetings are in the weeks of 7 and 14 December 2026, in New York's afternoon.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});

const list = (page: import('@playwright/test').Page) => page.getByRole('complementary');

test('the sidebar lists the week’s meetings day by day, and passes axe', async ({ page }) => {
  await page.goto('/#/c');
  const sidebar = list(page);
  await expect(sidebar.getByRole('heading', { name: '7 Dec – 13 Dec' })).toBeVisible();
  const tuesday = sidebar.getByRole('region', { name: 'Tue 8 Dec' });
  await expect(tuesday.getByRole('link', { name: /10:00\s*Offsite planning/ })).toBeVisible();
  await expect(tuesday.getByText('OFF', { exact: true })).toBeVisible();
  await expect(tuesday.getByLabel('Recurring series')).toBeVisible();
  await expect(
    sidebar.getByRole('region', { name: 'Thu 10 Dec' }).getByRole('link', { name: /Coffee/ }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('the arrows move the week, and Today comes back', async ({ page }) => {
  await page.goto('/#/c');
  const sidebar = list(page);
  await sidebar.getByRole('link', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/#\/c\?w=2026-12-14$/);
  await expect(sidebar.getByRole('heading', { name: '14 Dec – 20 Dec' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: /Coffee/ })).toHaveCount(0);
  await expect(page.getByRole('main').getByText('Week of 14 December')).toBeVisible();
  await sidebar.getByRole('link', { name: 'Today' }).click();
  await expect(page).toHaveURL(/#\/c$/);
});

test('a meeting opened from the list is marked there, and the list keeps its week', async ({
  page,
}) => {
  await page.goto('/#/c?w=2026-12-14');
  await list(page)
    .getByRole('link', { name: /Offsite planning/ })
    .click();
  await expect(page).toHaveURL(/#\/c\/2\?w=2026-12-14$/);
  await expect(list(page).getByRole('link', { name: /Offsite planning/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(list(page).getByRole('heading', { name: '14 Dec – 20 Dec' })).toBeVisible();
});

test('a series lists its meetings, upcoming then past, and can be cleared', async ({ page }) => {
  await page.goto('/#/c?series=1');
  const sidebar = list(page);
  await expect(sidebar.getByRole('heading', { name: 'Offsite planning' })).toBeVisible();
  await expect(
    sidebar.getByRole('region', { name: 'Upcoming' }).getByText('Tue 15 Dec'),
  ).toBeVisible();
  await expect(sidebar.getByRole('region', { name: 'Past' }).getByText('Tue 8 Dec')).toBeVisible();
  await sidebar.getByRole('link', { name: 'Clear the filter' }).click();
  await expect(page).toHaveURL(/#\/c$/);
});

test('picking a project lists its meetings', async ({ page }) => {
  await page.goto('/#/c');
  const sidebar = list(page);
  const project = sidebar.getByRole('combobox', { name: 'Project' });
  const option = project.locator('option').nth(1);
  await project.selectOption((await option.getAttribute('value')) ?? '');
  await expect(page).toHaveURL(/project=\d+/);
  await expect(sidebar.getByRole('heading', { name: 'All meetings' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: / meetings$/ })).toBeVisible();
});

test('a week with no meetings says so in the list', async ({ page }) => {
  await page.goto('/#/c?w=2027-03-01');
  await expect(
    list(page).getByText('No meetings this week yet. Sync to pull them from your calendar.'),
  ).toBeVisible();
});

test('a meeting opened from a link lists its own week', async ({ page }) => {
  await page.goto('/#/c/2');
  await expect(list(page).getByRole('heading', { name: '14 Dec – 20 Dec' })).toBeVisible();
  await expect(list(page).getByRole('link', { name: /Offsite planning/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
