import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, noAutoSync } from './calendar-fixtures.ts';

// Meeting 1 (Tuesday 8 December 2026, 30 minutes) has agenda 1: Dates (15 minutes) and Venues
// (10), both covered. Meeting 2 is next Tuesday, with none. It's Friday the 11th. Writes are
// answered here, so the mock other tests share stays as it is.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});
// Routes below fetch from the mock; one still out as a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const main = (page: Page) => page.getByRole('main');
const items = (page: Page) => main(page).getByRole('list', { name: 'Agenda items' });

async function openAgenda(page: Page) {
  await page.goto('/#/c/1');
  await main(page).getByRole('tab', { name: 'Agenda' }).click();
}

test('the agenda shows its goal, its items in order with their time, and passes axe', async ({
  page,
}) => {
  await openAgenda(page);
  await expect(main(page).getByText('Leave with dates and two venues.')).toBeVisible();
  await expect(items(page).getByRole('listitem')).toHaveCount(2);
  await expect(items(page).getByRole('listitem').first()).toContainText('1.Dates15 min');
  await expect(items(page).getByRole('listitem').last()).toContainText('2.Venues10 min');
  await expect(main(page).getByRole('checkbox', { name: 'Covered: Dates' })).toBeChecked();
  await expect(main(page).getByText('25 of 30 minutes')).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('an item is marked covered, moved and removed', async ({ page }) => {
  const changed = await answer(page, '**/api/agenda-items/*', 'PATCH', { id: 2 });
  const removed: string[] = [];
  await page.route('**/api/agenda-items/*', (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    removed.push(route.request().url());
    return route.fulfill({ status: 204 });
  });
  await openAgenda(page);
  // A click, not uncheck(): the mock still says covered, so the box goes back once it reloads.
  await main(page).getByRole('checkbox', { name: 'Covered: Dates' }).click();
  await expect(main(page).getByRole('button', { name: 'Move Dates up' })).toBeDisabled();
  await main(page).getByRole('button', { name: 'Move Venues up' }).click();
  await main(page).getByRole('button', { name: 'Remove Venues' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remove “Venues”?' });
  await dialog.getByRole('button', { name: 'Remove item' }).click();
  await expect.poll(() => removed).toEqual([expect.stringMatching(/agenda-items\/2$/)]);
  expect(changed).toEqual([{ isDone: false }, { position: 1 }]);
});

test('an item is added at the end, and changed in place', async ({ page }) => {
  const added = await answer(page, '**/api/agendas/1/agenda-items', 'POST', { id: 9 });
  const changed = await answer(page, '**/api/agenda-items/1', 'PATCH', { id: 1 });
  await openAgenda(page);
  const add = main(page).getByRole('form', { name: 'Add an item' });
  await add.getByRole('button', { name: 'Add item' }).click();
  await expect(add.getByText('Give it a title')).toBeVisible();
  await add.getByRole('textbox', { name: 'Item' }).fill('Budget');
  await add.getByRole('spinbutton', { name: 'Minutes' }).fill('5');
  await add.getByRole('button', { name: 'Add item' }).click();
  await expect(add.getByRole('textbox', { name: 'Item' })).toHaveValue('');
  expect(added).toEqual([{ title: 'Budget', minutes: 5 }]);

  await main(page).getByRole('button', { name: 'Change Dates' }).click();
  const change = main(page).getByRole('form', { name: 'Change Dates' });
  await change.getByRole('textbox', { name: 'Item' }).fill('Dates in March');
  await change.getByRole('textbox', { name: 'Notes' }).fill('Avoid school holidays.');
  await change.getByRole('button', { name: 'Save' }).click();
  await expect(change).toBeHidden();
  expect(changed).toEqual([
    { title: 'Dates in March', minutes: 15, notes: 'Avoid school holidays.' },
  ]);
});

test('the goal is changed', async ({ page }) => {
  const sent = await answer(page, '**/api/agendas/1', 'PATCH', { id: 1 });
  await openAgenda(page);
  await main(page).getByRole('button', { name: 'Change', exact: true }).click();
  await main(page).getByRole('textbox', { name: 'Goal' }).fill('Leave with dates.');
  await main(page).getByRole('textbox', { name: 'Goal' }).press('Enter');
  await expect(main(page).getByRole('textbox', { name: 'Goal' })).toBeHidden();
  expect(sent).toEqual([{ goal: 'Leave with dates.' }]);
});

test('Claude is asked to improve the agenda, in words or with a quick ask', async ({ page }) => {
  const runs = await answer(page, '**/api/meetings/1/runs', 'POST', { id: 99 });
  await openAgenda(page);
  await main(page).getByRole('button', { name: 'Improve' }).click();
  await expect(main(page).getByText('Say what to change')).toBeVisible();
  await main(page)
    .getByRole('textbox', { name: 'How to improve the agenda' })
    .fill('Pricing first');
  await main(page).getByRole('button', { name: 'Improve' }).click();
  await expect(page.getByText('Claude is drafting the agenda…').first()).toBeVisible();
  await main(page).getByRole('button', { name: 'Shorter' }).click();
  await expect.poll(() => runs.length).toBe(2);
  expect(runs).toEqual([
    { kind: 'agenda', instructions: 'Pricing first' },
    {
      kind: 'agenda',
      instructions: 'Make it shorter and easier to scan, without losing items.',
    },
  ]);
});

test('before a meeting with no agenda, drafting one is the main action', async ({ page }) => {
  const runs = await answer(page, '**/api/meetings/2/runs', 'POST', { id: 99 });
  await page.goto('/#/c/2');
  await main(page).getByRole('button', { name: 'Draft agenda' }).click();
  await expect(page.getByText('Claude is drafting the agenda…')).toBeVisible();
  expect(runs).toEqual([{ kind: 'agenda' }]);
});

test('items that can’t be loaded say so, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/agendas/1/agenda-items', (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: 'internal' } } }) : route.fallback(),
  );
  await openAgenda(page);
  await expect(main(page).getByText('Couldn’t load the agenda’s items.')).toBeVisible({
    timeout: 10_000,
  });
  fail = false;
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(items(page).getByRole('listitem')).toHaveCount(2);
});

test('a move takes the neighbour’s place, even with a gap left by a removed item', async ({
  page,
}) => {
  await page.route('**/api/agendas/1/agenda-items', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as { position: number }[];
    // Positions 1 and 3: item 2 is gone.
    return route.fulfill({ json: list.map((item, i) => ({ ...item, position: i * 2 + 1 })) });
  });
  const changed = await answer(page, '**/api/agenda-items/*', 'PATCH', { id: 2 });
  await openAgenda(page);
  await main(page).getByRole('button', { name: 'Move Venues up' }).click();
  await expect.poll(() => changed).toEqual([{ position: 1 }]);
});

test('while Claude works on the meeting, the agenda can’t be sent to it again', async ({
  page,
}) => {
  await page.route('**/api/meetings/1', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const meeting = (await response.json()) as Record<string, unknown>;
    return route.fulfill({ json: { ...meeting, activeRunId: 3 } });
  });
  await openAgenda(page);
  await expect(items(page).getByRole('listitem')).toHaveCount(2);
  await expect(main(page).getByRole('button', { name: 'Improve' })).toHaveCount(0);
});

test('Covered changes at once, before it’s saved', async ({ page }) => {
  let release: () => void = () => undefined;
  const saved = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/agenda-items/1', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await saved;
    return route.fulfill({ json: { id: 1 } });
  });
  await openAgenda(page);
  const covered = main(page).getByRole('checkbox', { name: 'Covered: Dates' });
  await covered.click();
  await expect(covered).not.toBeChecked();
  release();
});

test('Covered stays changed when a live update reads the agenda again before it’s saved', async ({
  page,
}) => {
  // Keeps the page's live connection, to send it an update.
  await page.addInitScript(() => {
    const Real = window.EventSource;
    window.EventSource = class extends Real {
      constructor(url: string | URL) {
        super(url);
        window.addEventListener('test:live', (event) => {
          this.dispatchEvent(
            new MessageEvent('changed', { data: JSON.stringify((event as CustomEvent).detail) }),
          );
        });
      }
    };
  });
  let release: () => void = () => undefined;
  const saved = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/agenda-items/1', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await saved;
    return route.fulfill({ json: { id: 1 } });
  });
  await openAgenda(page);
  const covered = main(page).getByRole('checkbox', { name: 'Covered: Dates' });
  await covered.click();
  await expect(covered).not.toBeChecked();
  const again = page.waitForResponse('**/api/agendas/1/agenda-items');
  await page.evaluate(() => {
    const detail = {
      type: 'changed',
      change: 'updated',
      resource: 'agenda-item',
      id: 2,
      taskId: null,
      meetingId: 1,
      conversationId: null,
    };
    window.dispatchEvent(new CustomEvent('test:live', { detail }));
  });
  await (await again).finished();
  // Long enough for the page to show the answer, which still has it covered.
  await page.waitForTimeout(300);
  await expect(covered).not.toBeChecked();
  release();
});
