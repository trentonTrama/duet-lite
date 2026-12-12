import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { noAutoSync } from './calendar-fixtures.ts';

// Half an hour after the mock's last sync of this week, so nothing syncs on its own unless a
// test says so. Writes are answered here, so the mock other tests share stays as it is.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
});

const running = {
  id: 2,
  from: '2026-12-07T05:00:00Z',
  to: '2026-12-14T05:00:00Z',
  status: 'running',
  activity: 'Reading your calendar…',
  summary: null,
  error: null,
  createdAt: '2026-12-11T08:30:00Z',
  finishedAt: null,
};

// Syncs as the page will see them, and what it asks to start or stop.
async function fakeSyncs(page: Page, syncs: object[]) {
  const sent: { method: string; body: unknown }[] = [];
  let list = syncs;
  await page.route('**/api/calendar-syncs**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: list });
    sent.push({ method: request.method(), body: request.postDataJSON() as unknown });
    list = request.method() === 'POST' ? [running, ...list] : [{ ...running, status: 'stopped' }];
    return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: list[0] });
  });
  return sent;
}

const sidebar = (page: Page) => page.getByRole('complementary');

test('the sidebar says when this week last synced, and Sync reads it again', async ({ page }) => {
  // Faked from the start: a test elsewhere may leave a sync running in the mock.
  await noAutoSync(page);
  const done = {
    ...running,
    id: 1,
    status: 'done',
    activity: null,
    summary: '2 new, 1 updated, 1 recording',
    finishedAt: '2026-12-11T08:01:00Z',
  };
  const sent = await fakeSyncs(page, [done]);
  await page.goto('/#/c');
  await expect(sidebar(page).getByRole('status', { name: 'Sync' })).toHaveText(
    'Synced 29 minutes ago · 2 new, 1 updated, 1 recording',
  );
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  await page.goto('/#/c?w=2026-12-14');
  await expect(sidebar(page).getByRole('status', { name: 'Sync' })).toHaveText('Not synced yet');
  await sidebar(page).getByRole('button', { name: 'Sync' }).click();
  await expect(sidebar(page).getByText('Reading your calendar…')).toBeVisible();
  await expect(sidebar(page).getByRole('button', { name: 'Sync' })).toBeDisabled();
  expect(sent.at(-1)?.body).toEqual({
    from: '2026-12-14T05:00:00.000Z',
    to: '2026-12-21T05:00:00.000Z',
  });
  await sidebar(page).getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: 'PATCH', body: { status: 'stopped' } });
});

test('a week that hasn’t synced lately syncs on its own as it opens', async ({ page }) => {
  const sent = await fakeSyncs(page, []);
  await page.goto('/#/c?w=2026-12-14');
  await expect(sidebar(page).getByText('Reading your calendar…')).toBeVisible();
  expect(sent).toHaveLength(1);
  await expect(sidebar(page).getByText('No meetings this week yet.', { exact: false })).toHaveCount(
    0,
  );
});

test('a failed sync says why', async ({ page }) => {
  await fakeSyncs(page, [{ ...running, status: 'failed', error: 'No calendar is connected.' }]);
  await page.goto('/#/c?w=2027-03-01');
  await expect(sidebar(page).getByRole('status', { name: 'Sync' })).toHaveText(
    'Sync failed: No calendar is connected.',
  );
});

test('Add meeting asks for a title, then adds it and opens it', async ({ page }) => {
  let body: unknown;
  await page.route('**/api/meetings', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    body = route.request().postDataJSON() as unknown;
    return route.fulfill({
      status: 201,
      json: {
        ...(body as object),
        id: 3,
        seriesId: null,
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
        createdAt: '2026-12-11T08:30:00Z',
        updatedAt: '2026-12-11T08:30:00Z',
      },
    });
  });
  await page.goto('/#/c');
  await page.getByRole('main').getByRole('button', { name: 'Add meeting' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a meeting' });
  await dialog.getByRole('button', { name: 'Add meeting' }).click();
  await expect(dialog.getByText('Give it a title')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Walk with Jun');
  await dialog.getByLabel('Date').fill('2026-12-11');
  await dialog.getByLabel('Start').fill('12:00');
  await dialog.getByRole('spinbutton', { name: 'Minutes' }).fill('45');
  await dialog.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(page).toHaveURL(/#\/c\/3$/);
  await expect(dialog).toBeHidden();
  expect(body).toEqual({
    title: 'Walk with Jun',
    startsAt: '2026-12-11T17:00:00.000Z',
    endsAt: '2026-12-11T17:45:00.000Z',
    projectId: null,
    description: null,
  });
});

test('syncs that can’t be loaded say so, not that the week never synced', async ({ page }) => {
  await noAutoSync(page);
  await page.route('**/api/calendar-syncs', (route) =>
    route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'x' } } }),
  );
  await page.goto('/#/c?w=2027-03-01');
  const line = sidebar(page).getByRole('status', { name: 'Sync' });
  await expect(line).toHaveText(/Couldn’t load the syncs\./, { timeout: 15_000 });
  await expect(sidebar(page).getByText('No meetings this week.', { exact: true })).toBeVisible();
});
