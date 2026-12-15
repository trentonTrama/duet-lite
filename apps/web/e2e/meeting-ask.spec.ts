import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, noAutoSync } from './calendar-fixtures.ts';

// Meeting 1 is on now: Tuesday 8 December 2026, 15:00 to 15:30 UTC. Once it's over its Conversations
// tab takes Ask's place (meeting-conversations.spec.ts). It has one conversation (4).
// Writes are answered here, so the mock other tests share stays as it is.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T15:10:00Z'));
  await noAutoSync(page);
});
// A route below fetches from the mock; a request still out as a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const main = (page: Page) => page.getByRole('main');
const ask = (page: Page) => main(page).getByRole('region', { name: 'Ask about this meeting' });

test('a meeting lists its conversations under Ask, and passes axe', async ({ page }) => {
  await page.goto('/#/c/1');
  const list = ask(page).getByRole('list', { name: 'Conversations about this meeting' });
  await expect(
    list.getByRole('link', { name: /Bring the quotes to the next one\./ }),
  ).toHaveAttribute('href', '/#/conversations/4');
  // It has started, so today's questions are offered.
  await expect(ask(page).getByRole('button', { name: 'What did I commit to?' })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('a question starts the meeting’s conversation and opens it', async ({ page }) => {
  const sent = await answer(page, '**/api/meetings/1/conversations', 'POST', { id: 8 });
  await page.goto('/#/c/1');
  await ask(page).getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(ask(page).getByText('Type a question first')).toBeVisible();
  await ask(page).getByRole('textbox', { name: 'Your question' }).fill('  Who books the venue? ');
  await ask(page).getByRole('textbox', { name: 'Your question' }).press('Enter');
  await expect(page).toHaveURL(/#\/conversations\/8$/);
  expect(sent).toEqual([{ body: 'Who books the venue?' }]);
});

test('a suggestion asks its question', async ({ page }) => {
  const sent = await answer(page, '**/api/meetings/1/conversations', 'POST', { id: 9 });
  await page.goto('/#/c/1');
  await ask(page).getByRole('button', { name: 'What did we decide?' }).click();
  await expect(page).toHaveURL(/#\/conversations\/9$/);
  await expect(page.getByText('Type a question first')).toHaveCount(0);
  expect(sent).toEqual([{ body: 'What did we decide in this meeting, and who agreed?' }]);
});

test('before a meeting there are no suggestions, and no conversations yet says so', async ({
  page,
}) => {
  await page.route('**/api/meetings/2/conversations', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback(),
  );
  await page.goto('/#/c/2');
  await expect(ask(page).getByText('No conversations about this meeting yet.')).toBeVisible();
  await expect(ask(page).getByRole('button', { name: 'What did I commit to?' })).toHaveCount(0);
});

test('conversations that can’t be loaded say so, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/meetings/1/conversations', (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: 'internal' } } }) : route.fallback(),
  );
  await page.goto('/#/c/1');
  await expect(ask(page).getByText('Couldn’t load the meeting’s conversations.')).toBeVisible({
    timeout: 10_000,
  });
  fail = false;
  await ask(page).getByRole('button', { name: 'Try again' }).click();
  await expect(
    ask(page).getByRole('list', { name: 'Conversations about this meeting' }),
  ).toBeVisible();
});

test('a cancelled meeting keeps its conversations but asks nothing, as today', async ({ page }) => {
  await page.route('**/api/meetings/1', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const meeting = (await response.json()) as Record<string, unknown>;
    return route.fulfill({ json: { ...meeting, isCancelled: true } });
  });
  await page.goto('/#/c/1');
  await expect(
    ask(page).getByRole('list', { name: 'Conversations about this meeting' }),
  ).toBeVisible();
  await expect(ask(page).getByRole('textbox', { name: 'Your question' })).toHaveCount(0);
});
