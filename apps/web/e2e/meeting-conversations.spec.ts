import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, noAutoSync } from './calendar-fixtures.ts';

// Meeting 1 was on Tuesday 8 December 2026; it's Friday the 11th. It has one conversation (4).
// Writes are answered here, so the mock other tests share stays as it is.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const tab = (page: Page) => page.getByRole('tabpanel', { name: 'Conversations' });
const box = (page: Page) => tab(page).getByRole('textbox', { name: 'Ask about this meeting' });

test('a meeting has its conversations as threads in a tab, and passes axe', async ({ page }) => {
  await page.goto('/#/c/1');
  await page.getByRole('tab', { name: 'Conversations' }).click();
  const threads = tab(page).getByRole('list', { name: 'Summary' });
  const thread = threads.getByRole('button', { name: /Bring the quotes to the next one\./ });
  await expect(thread).toContainText('15h ago');
  await expect(tab(page).getByRole('button', { name: 'What did I commit to?' })).toBeVisible();
  await thread.click();
  // Read and answered in place.
  await expect(threads.getByRole('button', { name: 'Reply' })).toBeVisible();
  await expect(page).toHaveURL(/#\/c\/1\?tab=conversations$/);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

// Before meeting 1, while it's on, and after.
for (const [when, time] of [
  ['before', '2026-12-08T09:00:00Z'],
  ['during', '2026-12-08T15:10:00Z'],
  ['after', '2026-12-11T08:30:00Z'],
] as const) {
  test(`${when} a meeting, Ask is in the Conversations tab and no other`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(time));
    await page.goto('/#/c/1');
    const tabs = page.getByRole('tablist', { name: 'Meeting' }).getByRole('tab');
    await expect(tabs.filter({ hasText: 'Conversations' })).toBeVisible();
    for (const one of await tabs.all()) {
      await one.click();
      await expect(one).toHaveAttribute('aria-selected', 'true');
      const isHere = (await one.textContent())?.startsWith('Conversations') ?? false;
      await expect(page.getByRole('textbox', { name: 'Ask about this meeting' })).toHaveCount(
        isHere ? 1 : 0,
      );
      // Today's questions are about what was said, so they wait until it starts.
      await expect(page.getByRole('button', { name: 'What did I commit to?' })).toHaveCount(
        isHere && when !== 'before' ? 1 : 0,
      );
    }
  });
}

test('threads are under the part of the meeting they’re about, and a button jumps to each', async ({
  page,
}) => {
  await page.route('**/api/meetings/1/conversations', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const [comment] = (await (await route.fetch()).json()) as Record<string, unknown>[];
    const one = (id: number, title: string, createdAt: string, tags: object[] = []) => ({
      ...comment,
      id,
      title,
      blurb: `How “${title}” opens.`,
      tags,
      createdAt,
    });
    return route.fulfill({
      json: [
        one(24, 'Is the hall free?', '2026-12-10T18:00:00Z'),
        one(23, 'Action items', '2026-12-10T15:00:00Z', [
          { resource: 'action-item', resourceId: 1, section: null, quote: null },
        ]),
        comment,
        one(22, 'Summary', '2026-12-10T14:55:00Z'),
        one(21, 'Agenda and prep', '2026-12-07T09:00:00Z'),
      ],
    });
  });
  await page.route('**/api/meetings/1/runs', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const [run] = (await (await route.fetch()).json()) as Record<string, unknown>[];
    return route.fulfill({
      json: [
        { ...run, id: 92, kind: 'summary', conversationId: 22 },
        { ...run, id: 91, kind: 'prep', conversationId: 21 },
      ],
    });
  });
  await page.goto('/#/c/1?tab=conversations');
  const jumps = tab(page).getByRole('navigation', { name: 'Jump to' }).getByRole('button');
  await expect(jumps).toHaveText(['Agenda and prep1', 'Summary2', 'Action items1', 'Questions1']);
  await expect(tab(page).getByRole('heading', { level: 3 })).toHaveText([
    'Agenda and prep',
    'Summary',
    'Action items',
    'Questions',
  ]);
  await expect(
    tab(page).getByRole('list', { name: 'Summary' }).getByRole('listitem'),
  ).toContainText(['Summary', 'Bring the quotes']);
  await jumps.filter({ hasText: 'Questions' }).click();
  const heading = tab(page).getByRole('heading', { name: 'Questions', level: 3 });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('a meeting nobody has talked about yet says so, and can be asked about', async ({ page }) => {
  await page.route('**/api/meetings/2/conversations', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback(),
  );
  await page.goto('/#/c/2?tab=conversations');
  await expect(tab(page).getByText('No messages yet. Start a thread.')).toBeVisible();
  await expect(box(page)).toBeVisible();
});

test('an agenda comment opens its thread, and the address survives a reload', async ({ page }) => {
  await page.goto('/#/c/1?tab=agenda');
  await page.getByRole('button', { name: 'Comments on Venues: 1' }).click();
  await page.getByRole('link', { name: /Bring the quotes/ }).click();
  await expect(page).toHaveURL(/#\/c\/1\?tab=conversations&thread=4$/);
  const reply = tab(page).getByRole('button', { name: 'Reply', exact: true });
  await expect(reply).toBeVisible();
  await page.reload();
  await expect(reply).toBeVisible();
});

test('a question, or a suggested one, starts a thread without leaving the page', async ({
  page,
}) => {
  const sent = await answer(page, '**/api/meetings/1/conversations', 'POST', { id: 4 });
  await page.goto('/#/c/1?tab=conversations');
  await box(page).fill('  Who books the venue? ');
  await box(page).press('Enter');
  await expect.poll(() => sent).toEqual([{ body: 'Who books the venue?' }]);
  await expect(box(page)).toHaveValue('');
  // It opens where it is.
  await expect(tab(page).getByRole('button', { name: 'Collapse', exact: true })).toBeVisible();
  await tab(page).getByRole('button', { name: 'What did we decide?' }).click();
  await expect.poll(() => sent).toHaveLength(2);
  expect(sent[1]).toEqual({ body: 'What did we decide in this meeting, and who agreed?' });
  await expect(page).toHaveURL(/#\/c\/1\?tab=conversations$/);
});

test('a cancelled meeting keeps its threads but starts no new one, as today', async ({ page }) => {
  await page.route('**/api/meetings/1', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const meeting = (await response.json()) as Record<string, unknown>;
    return route.fulfill({ json: { ...meeting, isCancelled: true } });
  });
  await page.goto('/#/c/1?tab=conversations');
  await expect(tab(page).getByRole('list', { name: 'Summary' })).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});

test('conversations that can’t be loaded say so, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/meetings/1/conversations', (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: 'internal' } } }) : route.fallback(),
  );
  await page.goto('/#/c/1?tab=conversations');
  const again = tab(page).getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible({ timeout: 10_000 });
  fail = false;
  await again.click();
  await expect(tab(page).getByRole('list', { name: 'Summary' })).toBeVisible();
});
