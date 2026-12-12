import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { noAutoSync } from './calendar-fixtures.ts';

// Meeting 1 was on Tuesday 8 December 2026; it's Friday the 11th. Writes are answered here, so
// the mock other tests share stays as it is.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});
// Routes below fetch from the mock; one still out as a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

/** Answers `method` calls to `url` here, and keeps what they sent. */
async function answer(page: Page, url: string, method: string, json: object = {}) {
  const sent: unknown[] = [];
  await page.route(url, (route) => {
    if (route.request().method() !== method) return route.fallback();
    sent.push(route.request().postDataJSON() as unknown);
    return route.fulfill({ status: method === 'POST' ? 201 : 200, json });
  });
  return sent;
}

const main = (page: Page) => page.getByRole('main');

test('a meeting’s page shows when it was, who came, its series and project, and passes axe', async ({
  page,
}) => {
  await page.goto('/#/c/1');
  await expect(
    main(page).getByRole('heading', { level: 1, name: 'Offsite planning' }),
  ).toBeVisible();
  await expect(main(page).getByText('Tuesday 8 December')).toBeVisible();
  await expect(main(page).getByText('10:00 – 10:30')).toBeVisible();
  await expect(main(page).getByText('ended 3 days ago')).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'Join' })).toHaveAttribute(
    'href',
    'https://example.com/join/1',
  );
  await expect(main(page).getByRole('list', { name: 'Invited' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await expect(main(page).getByRole('link', { name: 'Series · 2 meetings' })).toBeVisible();
  await expect(main(page).getByRole('checkbox', { name: 'whole series' })).toBeChecked();
  // Over, so summarizing is the main action.
  await expect(main(page).getByRole('button', { name: 'Summarize again' })).toBeVisible();
  await expect(
    main(page).getByRole('link', { name: /Tue 15 Dec\s*Offsite planning\s*next/ }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('Prepare starts Claude on the meeting', async ({ page }) => {
  const sent = await answer(page, '**/api/meetings/1/runs', 'POST', { id: 99 });
  await page.goto('/#/c/1');
  await main(page).getByRole('button', { name: 'Prepare' }).click();
  await expect(page.getByText('Claude is preparing…')).toBeVisible();
  expect(sent).toEqual([{ kind: 'prep' }]);
});

test('while Claude works on it, what it’s doing and Stop take the buttons’ place', async ({
  page,
}) => {
  await page.route('**/api/meetings/1', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ json: { ...((await response.json()) as object), activeRunId: 85 } });
  });
  await page.route('**/api/runs/85', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const run = (await response.json()) as object;
    return route.fulfill({
      json: { ...run, status: 'running', activity: 'Reading the transcript…' },
    });
  });
  const sent = await answer(page, '**/api/runs/85', 'PATCH');
  await page.goto('/#/c/1');
  await expect(main(page).getByText('Reading the transcript…')).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Prepare' })).toHaveCount(0);
  await main(page).getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => sent).toEqual([{ status: 'stopped' }]);
});

test('picking a project for the whole series changes the series', async ({ page }) => {
  const series = await answer(page, '**/api/meeting-series/1', 'PATCH', { id: 1 });
  await page.goto('/#/c/1');
  const picker = main(page).getByRole('combobox', { name: 'Project' });
  // Once the series is known, the picker links it.
  await expect(main(page).getByRole('checkbox', { name: 'whole series' })).toBeChecked();
  await picker.selectOption({ index: 0 });
  await expect.poll(() => series).toEqual([{ projectId: null }]);
});

test('a meeting added here can be deleted, after asking', async ({ page }) => {
  const sent = await answer(page, '**/api/meetings/3', 'DELETE');
  await page.goto('/#/c/3');
  await main(page).getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this meeting?' });
  await dialog.getByRole('button', { name: 'Delete meeting' }).click();
  await expect(page).toHaveURL(/#\/c$/);
  expect(sent).toHaveLength(1);
  // A calendar meeting comes back with the next sync, so it has no Delete.
  await page.goto('/#/c/1');
  await expect(main(page).getByRole('button', { name: 'Summarize again' })).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
});

test('a meeting that isn’t there says so', async ({ page }) => {
  await page.goto('/#/c/999');
  await expect(main(page).getByRole('heading', { name: 'Meeting not found' })).toBeVisible();
  await expect(main(page).getByText('It may have been removed from your calendar.')).toBeVisible();
});

test('a failed last run says why', async ({ page }) => {
  await page.route('**/api/meetings/1/runs', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const [run] = (await response.json()) as object[];
    return route.fulfill({ json: [{ ...run, status: 'failed', error: 'No recording found.' }] });
  });
  await page.goto('/#/c/1');
  await expect(main(page).getByRole('alert')).toHaveText(
    'Claude’s last run failed: No recording found.',
  );
});
