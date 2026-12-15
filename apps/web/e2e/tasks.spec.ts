import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock's sample TODOs: #12 with its sub-TODOs #13 (running) and #14 (done).
test('the sidebar lists the TODOs, filters them, and opens one', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('list', { name: 'TODOs' });
  const offsite = list.getByRole('link', { name: /#12/ });
  await expect(offsite).toContainText('Plan the team offsite');
  await expect(offsite).toContainText('2 open questions');
  const kids = page.getByRole('list', { name: 'Sub-TODOs of #12' });
  await expect(kids.getByRole('link', { name: /Compare three venues/ })).toBeVisible();
  await expect(page.getByText('1 more not shown by this filter')).toBeVisible();
  expect((await new AxeBuilder({ page }).include('aside').analyze()).violations).toEqual([]);

  await page.getByRole('radio', { name: 'Done' }).check({ force: true });
  await expect(kids.getByRole('link', { name: /Draft the invitation email/ })).toBeVisible();
  await expect(offsite).toHaveCSS('opacity', '0.6');

  await page.getByRole('radio', { name: 'All' }).check({ force: true });
  await page.getByRole('searchbox', { name: 'Filter TODOs' }).fill('survey');
  await list.getByRole('link', { name: /Summarize the customer survey/ }).click();
  await expect(page).toHaveURL(/#\/t\/15$/);
  await expect(list.getByRole('link', { name: /#15/ })).toHaveAttribute('aria-current', 'page');
});

test('the list stays only on the TODO pages', async ({ page }) => {
  await page.goto('/#/c');
  await expect(page.getByRole('list', { name: 'TODOs' })).toHaveCount(0);
});

test('a TODO’s page: title, status, project, description, and Delete asks first', async ({
  page,
}) => {
  await page.goto('/#/t/13');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('#13');
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Compare three venues');
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue('in-progress');
  await expect(page.getByRole('link', { name: /sub-TODO of #12/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: /Delete #13/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('textbox', { name: 'Description' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByText('No description.')).toBeVisible();
});

test('a TODO that isn’t there says so', async ({ page }) => {
  await page.route('**/api/tasks/404', (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: 'not_found', message: 'There is no such thing', details: {} } },
    }),
  );
  await page.goto('/#/t/404');
  await expect(page.getByRole('heading', { name: 'TODO not found' })).toBeVisible();
});

test('a TODO’s sub-TODOs and related TODOs', async ({ page }) => {
  await page.goto('/#/t/12');
  const kids = page.getByRole('region', { name: 'Sub-TODOs' });
  await expect(kids).toContainText('1/2 closed');
  await expect(kids.getByRole('link', { name: /Compare three venues/ })).toContainText(
    'Claude working',
  );
  const related = page.getByRole('region', { name: 'Related' });
  await expect(related.getByRole('link', { name: /#18/ })).toBeVisible();
  await expect(related.getByRole('button', { name: 'Unlink #18' })).toBeVisible();
  await related.getByRole('button', { name: '+ Link' }).click();
  const picker = page.getByRole('combobox', { name: 'Find a TODO to link' });
  await expect(picker).toBeFocused();
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  await picker.press('Escape');
  await expect(picker).toHaveCount(0);
});

test('New TODO opens a form that needs a title or a description', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New TODO' }).click();
  const dialog = page.getByRole('dialog', { name: 'New TODO' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(dialog.getByRole('checkbox', { name: /Have Claude plan it/ })).toBeChecked();
  // Axe measures colors as they are: wait for the fade-in to end.
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: /Create/ }).click();
  await expect(dialog.getByText('Write a title or a description')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.goto('/#/t/12');
  await page
    .getByRole('region', { name: 'Sub-TODOs' })
    .getByRole('button', { name: '+ Add' })
    .click();
  await expect(page.getByRole('dialog', { name: 'New sub-TODO of #12' })).toBeVisible();
});

test('a TODO’s action plan', async ({ page }) => {
  await page.goto('/#/t/12');
  const plan = page.getByRole('region', { name: 'Action plan' });
  await expect(plan).toContainText('1/4 done');
  await expect(plan).toContainText('1 for you');
  await expect(plan.getByRole('checkbox', { name: 'Compare dates' })).toBeChecked();
  expect(
    (await new AxeBuilder({ page }).include('section[aria-label="Action plan"]').analyze())
      .violations,
  ).toEqual([]);
});

test('a plan step opened for its details', async ({ page }) => {
  await page.goto('/#/t/12');
  const plan = page.getByRole('region', { name: 'Action plan' });
  await expect(plan.getByRole('button', { name: '▶ Do it' })).toBeVisible();
  await plan.getByRole('button', { name: 'Pick the dates' }).click();
  await expect(plan.getByRole('link', { name: 'Open its conversation' })).toBeVisible();
  await expect(plan.getByRole('button', { name: 'Done — continue plan' })).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).include('section[aria-label="Action plan"]').analyze())
      .violations,
  ).toEqual([]);
  await plan.getByLabel('Notes').press('Escape');
  await expect(plan.getByLabel('Notes')).toHaveCount(0);
});

test('a TODO’s open questions, and its sub-TODO’s view of them', async ({ page }) => {
  await page.goto('/#/t/12');
  const panel = page.getByRole('region', { name: 'Open questions' });
  await expect(panel.getByText('What is the budget per person?')).toBeVisible();
  await expect(panel.getByRole('button', { name: '$500' })).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).include('section[aria-label="Open questions"]').analyze())
      .violations,
  ).toEqual([]);
  await page.goto('/#/t/13');
  await expect(panel).toContainText('with its parent and sibling sub-TODOs');
  await expect(
    panel.getByRole('link', { name: '#12 Plan the team offsite' }).first(),
  ).toBeVisible();
});

test('the inbox of every open question, from the sidebar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^\? \d+ open questions?$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Open questions' });
  await expect(dialog.getByRole('region', { name: '#12 Plan the team offsite' })).toBeVisible();
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole('link', { name: /#12/ }).first().click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/#\/t\/12$/);
});

test('choosing Done opens the wrap-up', async ({ page }) => {
  await page.goto('/#/t/12');
  await page.getByRole('combobox', { name: 'Status' }).selectOption('done');
  const dialog = page.getByRole('dialog', { name: /^Wrap up #12/ });
  await expect(dialog.getByRole('textbox', { name: 'Final notes' })).toBeFocused();
  await expect(dialog.getByRole('checkbox', { name: /lessons learned/ })).toBeVisible();
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Status' })).not.toHaveValue('done');
});

test('a TODO’s thread: collapsed, opened to reply, and the box for a new one', async ({ page }) => {
  await page.goto('/#/t/12');
  const thread = page.getByRole('region', { name: 'Thread' });
  const dates = thread.getByRole('button', { name: /Dates/ });
  // Closed, it says how it opens and how many replies it has.
  await expect(dates).toContainText('Which Friday suits most people?');
  await expect(dates).toContainText('3 replies');
  await expect(thread.getByRole('textbox', { name: 'New thread' })).toBeVisible();
  await dates.click();
  const open = thread.getByRole('region', { name: 'Dates' });
  await expect(open.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await expect(open.getByRole('checkbox', { name: 'Ask Claude' })).toBeChecked();
  expect(
    (await new AxeBuilder({ page }).include('section[aria-labelledby="task-thread"]').analyze())
      .violations,
  ).toEqual([]);
  await open.getByRole('textbox', { name: 'Message' }).press('Escape');
  await expect(open).toHaveCount(0);
});

test('a TODO’s Claude bar: where Claude works, the switch, and what the last run loaded', async ({
  page,
}) => {
  await page.goto('/#/t/12');
  await expect(page.getByText('✻ Claude in')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Claude' })).toBeChecked();
  await expect(page.getByLabel('What the last run loaded')).toContainText('Last run: auto mode');
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
});

test('the prompts for the open TODO sit under the Claude bar', async ({ page }) => {
  await page.goto('/#/t/12');
  const prompts = page.getByRole('group', { name: 'Prompts' });
  await expect(prompts.getByRole('link', { name: 'Add or edit prompts' })).toBeVisible();
  await expect(prompts.getByRole('button')).not.toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
});

test('the action plan links the documents it made', async ({ page }) => {
  await page.goto('/#/t/12');
  const plan = page.getByRole('region', { name: 'Action plan' });
  const chip = plan.getByRole('link', { name: 'travel.md' });
  await expect(chip).toBeVisible();
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  await chip.click();
  await expect(page).toHaveURL(/#\/t\/12\/a\/travel\.md$/);
});
