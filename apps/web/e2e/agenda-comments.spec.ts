import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, noAutoSync } from './calendar-fixtures.ts';

// Meeting 1's agenda has Dates (item 1) and Venues (item 2). Its conversation 4 is tagged with
// Venues. It's Friday 11 December 2026. Writes are answered here, so the mock others share stays.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const main = (page: Page) => page.getByRole('main');

async function openAgenda(page: Page) {
  await page.goto('/#/c/1');
  await main(page).getByRole('tab', { name: 'Agenda' }).click();
}

test('an item shows how many comments it has, and opens them, passing axe', async ({ page }) => {
  await openAgenda(page);
  await expect(main(page).getByRole('button', { name: 'Comment on Dates' })).toBeVisible();
  const venues = main(page).getByRole('button', { name: 'Comments on Venues: 1' });
  await venues.click();
  await expect(venues).toHaveAttribute('aria-expanded', 'true');
  await expect(
    main(page).getByRole('link', { name: 'Bring the quotes to the next one.' }).first(),
  ).toBeVisible();
  await expect(main(page).getByRole('textbox', { name: 'New comment on Venues' })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('a comment on an item starts a conversation tagged with it', async ({ page }) => {
  const sent = await answer(page, '**/api/meetings/1/conversations', 'POST', { id: 12 });
  await openAgenda(page);
  await main(page).getByRole('button', { name: 'Comment on Dates' }).click();
  const box = main(page).getByRole('textbox', { name: 'New comment on Dates' });
  await expect(box).toBeFocused();
  await main(page).getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(main(page).getByText('Write a comment first')).toBeVisible();
  await box.fill('Keep it to March, please.');
  await box.press('ControlOrMeta+Enter');
  await expect(page.getByText('Comment added. Claude answers in it.')).toBeVisible();
  await expect(box).toHaveValue('');
  expect(sent).toEqual([
    {
      body: 'Keep it to March, please.',
      tags: [{ resource: 'agenda-item', resourceId: 1 }],
    },
  ]);
});

test('comments on the agenda as a whole are listed under it', async ({ page }) => {
  await page.route('**/api/meetings/1/conversations', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as Record<string, unknown>[];
    return route.fulfill({
      json: list.map((c) => ({
        ...c,
        title: 'Too long overall',
        tags: [{ resource: 'agenda', resourceId: 1, section: null, quote: null }],
      })),
    });
  });
  await openAgenda(page);
  await expect(
    main(page)
      .getByRole('region', { name: 'Comments on the agenda' })
      .getByRole('link', { name: 'Too long overall' }),
  ).toHaveAttribute('href', '/#/conversations/4');
  await expect(main(page).getByRole('button', { name: 'Comment on Venues' })).toBeVisible();
});

test('comments that can’t be loaded say so, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/meetings/1/conversations', (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: 'internal' } } }) : route.fallback(),
  );
  await openAgenda(page);
  await expect(main(page).getByText('Couldn’t load the comments on the items.')).toBeVisible({
    timeout: 10_000,
  });
  fail = false;
  // Ask's list below fails too: this is the agenda's.
  await main(page)
    .getByRole('alert')
    .filter({ hasText: 'comments on the items' })
    .getByRole('button', { name: 'Try again' })
    .click();
  await expect(main(page).getByRole('button', { name: 'Comments on Venues: 1' })).toBeVisible();
});
