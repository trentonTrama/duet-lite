import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, noAutoSync } from './calendar-fixtures.ts';

// Meeting 1 agreed three things: "Plan the offsite for March" (Sam, TODO #12), "Ask the lake
// house for a quote" (Priya, due 14 December, no TODO) and "Write the invitation" (done, TODO
// #14). It's Friday 11 December 2026. Writes are answered here, so the mock others share stays.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

// The meeting page's Action items tab, opened from the address.
const section = (page: Page) => page.getByRole('tabpanel', { name: /^Action items/ });

test('the meeting lists what it agreed by owner, yours first, and passes axe', async ({ page }) => {
  await page.goto('/#/c/1?tab=action-items');
  await expect(section(page).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('tab', { name: 'Action items 2' })).toBeVisible();
  // Sam is the user: the meeting's attendees say so.
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText(['You', 'Priya Shah']);
  const mine = section(page).getByRole('region', { name: 'You' }).getByRole('listitem');
  await expect(mine).toHaveCount(2);
  await expect(mine.nth(0)).toContainText('Plan the offsite for March');
  await expect(mine.nth(0).getByRole('link', { name: 'TODO #12' })).toHaveAttribute(
    'href',
    '/#/t/12',
  );
  // An open item nobody gave a date is flagged; a done one isn't.
  await expect(mine.nth(0)).toContainText('No due date');
  await expect(mine.nth(1).getByRole('checkbox')).toBeChecked();
  await expect(mine.nth(1)).not.toContainText('No due date');
  const theirs = section(page).getByRole('region', { name: 'Priya Shah' }).getByRole('listitem');
  await expect(theirs).toHaveCount(1);
  await expect(theirs).toContainText('due Mon 14 Dec');
  await expect(theirs).not.toContainText('No due date');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('an action item is done, dismissed and changed', async ({ page }) => {
  const changed = await answer(page, '**/api/action-items/*', 'PATCH', { id: 2 });
  await page.goto('/#/c/1?tab=action-items');
  const lake = section(page).getByRole('listitem').filter({ hasText: 'lake house' });
  await lake.getByRole('checkbox').click();
  await expect.poll(() => changed).toEqual([{ status: 'done' }]);
  await lake.getByRole('button', { name: /^Dismiss/ }).click();
  await expect.poll(() => changed).toHaveLength(2);
  expect(changed[1]).toEqual({ status: 'dismissed' });
  await lake.getByRole('button', { name: /^Change/ }).click();
  const form = section(page).getByRole('form', { name: 'Change Ask the lake house for a quote' });
  await form.getByRole('textbox', { name: 'Who' }).fill('Noor');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => changed).toHaveLength(3);
  expect(changed[2]).toEqual({
    title: 'Ask the lake house for a quote',
    owner: 'Noor',
    dueOn: '2026-12-14',
  });
  // Esc leaves the form unchanged.
  await lake.getByRole('button', { name: /^Change/ }).click();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  expect(changed).toHaveLength(3);
  // A done item is unticked, not dismissed.
  const done = section(page).getByRole('listitem').filter({ hasText: 'Write the invitation' });
  await expect(done.getByRole('button', { name: /^Dismiss/ })).toHaveCount(0);
});

test('a TODO is made for an action item, in the meeting’s project', async ({ page }) => {
  const made = await answer(page, '**/api/tasks', 'POST', { id: 40 });
  const changed = await answer(page, '**/api/action-items/2', 'PATCH', { id: 2 });
  await page.goto('/#/c/1?tab=action-items');
  const lake = section(page).getByRole('listitem').filter({ hasText: 'lake house' });
  await lake.getByRole('button', { name: /^Make a TODO/ }).click();
  await expect(page.getByText('Made TODO #40')).toBeVisible();
  // It says where it came from, for Claude to plan it.
  expect(made).toEqual([
    {
      title: 'Ask the lake house for a quote',
      description:
        'An action item from the meeting “Offsite planning” on 2026-12-08. Owner: Priya. Due: 2026-12-14.',
      projectId: 3,
    },
  ]);
  expect(changed).toEqual([{ taskId: 40 }]);
});

// The lake house item's guidance box, opened with the keyboard.
async function guide(page: Page) {
  await page.goto('/#/c/1?tab=action-items');
  const lake = section(page).getByRole('listitem').filter({ hasText: 'lake house' });
  const button = lake.getByRole('button', { name: /^Make with guidance/ });
  await button.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Make a TODO with guidance' });
  const box = dialog.getByRole('textbox', { name: 'Guidance for Claude' });
  await expect(box).toBeFocused();
  return { button, dialog, box };
}
const from =
  'An action item from the meeting “Offsite planning” on 2026-12-08. Owner: Priya. Due: 2026-12-14.';

test('a TODO made with guidance has it in its description, for Claude', async ({ page }) => {
  const made = await answer(page, '**/api/tasks', 'POST', { id: 40 });
  const changed = await answer(page, '**/api/action-items/2', 'PATCH', { id: 2 });
  const runs = await answer(page, '**/api/tasks/*/runs', 'POST', { id: 1 });
  const { button, dialog, box } = await guide(page);
  // Once it has faded in: half-way, its colors are too faint.
  await expect(dialog).toHaveCSS('opacity', '1');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  // Closing it keeps what was typed, and makes nothing.
  await box.fill('- Ask for the winter rate\n- Draft it for Priya to send\n');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  expect(made).toEqual([]);
  await button.press('Enter');
  await expect(box).toHaveValue(/winter rate/);
  await box.press('ControlOrMeta+Enter');
  await expect(page.getByText('Made TODO #40')).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(made).toEqual([
    {
      title: 'Ask the lake house for a quote',
      description: `${from}\n\n**My guidance:**\n\n- Ask for the winter rate\n- Draft it for Priya to send`,
      projectId: 3,
    },
  ]);
  expect(changed).toEqual([{ taskId: 40 }]);
  // Adding the TODO starts Claude on it: a run asked for here would be a second one.
  expect(runs).toEqual([]);
});

test('guidance left empty makes the same TODO as none', async ({ page }) => {
  const made = await answer(page, '**/api/tasks', 'POST', { id: 40 });
  await answer(page, '**/api/action-items/2', 'PATCH', { id: 2 });
  const { dialog, box } = await guide(page);
  await box.fill('  \n');
  await dialog.getByRole('button', { name: 'Make a TODO' }).click();
  await expect(dialog).toBeHidden();
  expect(made).toEqual([
    { title: 'Ask the lake house for a quote', description: from, projectId: 3 },
  ]);
});

test('guidance is kept if the TODO can’t be made', async ({ page }) => {
  await page.route('**/api/tasks', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 500,
          json: { error: { code: 'internal', message: 'The disk is full.' } },
        })
      : route.fallback(),
  );
  const { dialog, box } = await guide(page);
  await box.fill('Ask for the winter rate');
  await dialog.getByRole('button', { name: 'Make a TODO' }).click();
  await expect(dialog.getByText('The disk is full.')).toBeVisible();
  await expect(box).toHaveValue('Ask for the winter rate');
  await expect(dialog.getByRole('button', { name: 'Make a TODO' })).toBeEnabled();
});

test('an existing TODO is linked to an action item', async ({ page }) => {
  const changed = await answer(page, '**/api/action-items/2', 'PATCH', { id: 2 });
  await page.goto('/#/c/1?tab=action-items');
  const lake = section(page).getByRole('listitem').filter({ hasText: 'lake house' });
  await lake.getByRole('button', { name: /^Link a TODO/ }).click();
  const dialog = page.getByRole('dialog', { name: /^Link a TODO/ });
  await dialog.getByRole('button', { name: 'Link' }).click();
  await expect(dialog.getByText('Pick one first')).toBeVisible();
  // In progress and blocked TODOs are offered; closed ones aren't.
  const todo = dialog.getByRole('combobox', { name: 'TODO' });
  await expect(
    todo.getByRole('option', { name: '#18 Share the venue shortlist with the team' }),
  ).toHaveCount(1);
  await expect(todo.getByRole('option', { name: /^#14 / })).toHaveCount(0);
  await dialog
    .getByRole('combobox', { name: 'TODO' })
    .selectOption({ label: '#16 Find venues for a spring event' });
  await dialog.getByRole('button', { name: 'Link' }).click();
  await expect(dialog).toBeHidden();
  expect(changed).toEqual([{ taskId: 16 }]);
});

test('a new action item is added, and an empty one says so', async ({ page }) => {
  const added = await answer(page, '**/api/agendas/1/action-items', 'POST', { id: 9 });
  await page.goto('/#/c/1?tab=action-items');
  const form = section(page).getByRole('form', { name: 'Add an action item' });
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(form.getByText('Say what was agreed')).toBeVisible();
  await form.getByRole('textbox', { name: 'Action item' }).fill('Book the coach');
  await form.getByRole('textbox', { name: 'Who' }).fill('Ola');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => added).toEqual([{ title: 'Book the coach', owner: 'Ola', dueOn: null }]);
  await expect(form.getByRole('textbox', { name: 'Action item' })).toHaveValue('');
});

test('a meeting with no agenda gets one for its first action item', async ({ page }) => {
  await page.route('**/api/meetings/1/agendas', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback(),
  );
  await page.route('**/api/meetings/1/action-items', (route) => route.fulfill({ json: [] }));
  const agenda = await answer(page, '**/api/meetings/1/agendas', 'POST', { id: 7 });
  const added = await answer(page, '**/api/agendas/7/action-items', 'POST', { id: 9 });
  await page.goto('/#/c/1?tab=action-items');
  await expect(section(page).getByText('Nothing agreed yet.')).toBeVisible();
  const form = section(page).getByRole('form', { name: 'Add an action item' });
  await form.getByRole('textbox', { name: 'Action item' }).fill('Book the coach');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => added).toHaveLength(1);
  expect(agenda).toEqual([{}]);
});

test('action items that can’t be loaded say so', async ({ page }) => {
  await page.route('**/api/meetings/1/action-items', (route) =>
    route.fulfill({ status: 500, json: { error: { code: 'internal' } } }),
  );
  await page.goto('/#/c/1?tab=action-items');
  await expect(section(page).getByText('Couldn’t load the action items.')).toBeVisible({
    timeout: 10_000,
  });
});

test('a TODO made but not linked says so, instead of offering to make another', async ({
  page,
}) => {
  await answer(page, '**/api/tasks', 'POST', { id: 40 });
  await page.route('**/api/action-items/2', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 409,
          json: { error: { code: 'conflict', message: 'Changed elsewhere.' } },
        })
      : route.fallback(),
  );
  await page.goto('/#/c/1?tab=action-items');
  const lake = section(page).getByRole('listitem').filter({ hasText: 'lake house' });
  await lake.getByRole('button', { name: /^Make a TODO/ }).click();
  await expect(page.getByText(/Made TODO #40, but couldn’t link it/)).toBeVisible();
});

test('nothing is added until the meeting’s agendas are known', async ({ page }) => {
  let release: () => void = () => undefined;
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/meetings/1/agendas', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await loaded;
    return route.fallback();
  });
  await page.goto('/#/c/1?tab=action-items');
  const add = section(page)
    .getByRole('form', { name: 'Add an action item' })
    .getByRole('button', { name: 'Add' });
  await expect(add).toBeDisabled();
  release();
  await expect(add).toBeEnabled();
});

test('a chip opens the document an action item’s TODO made', async ({ page }) => {
  await page.goto('/#/c/1?tab=action-items');
  const offsite = section(page).getByRole('listitem').filter({ hasText: 'Plan the offsite' });
  await offsite.getByRole('link', { name: 'travel.md' }).click();
  await expect(page).toHaveURL(/#\/t\/12\/a\/travel\.md$/);
  await expect(page.getByRole('main')).toContainText('travel.md');
});
