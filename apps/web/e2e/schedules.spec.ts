import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock, whose answers are the spec's examples: schedules 2 and 5.

test('the sidebar lists the schedules, and one opens with its run history', async ({ page }) => {
  await page.goto('/#/s');
  const list = page.getByRole('list', { name: 'Schedules' });
  await expect(list.getByRole('link', { name: /Daily check-in/ })).toContainText('Paused');
  await list.getByRole('link', { name: /Weekly digest/ }).click();
  await expect(page).toHaveURL(/#\/s\/2$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Weekly digest' })).toBeVisible();
  const history = page.getByRole('region', { name: 'Run history' });
  await expect(history.getByRole('link', { name: /#17 Weekly digest/ })).toBeVisible();
  await expect(history.getByText('Failed: The working folder does not exist.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('Run now starts a run and says so', async ({ page }) => {
  // Writes need the app's token; the mock takes any.
  await page.goto('/?token=e2e#/s/2');
  await page.getByRole('button', { name: 'Run now' }).click();
  // Which TODO depends on the mock's answer.
  await expect(page.getByText(/^Started a run/)).toBeVisible();
});

test('a new schedule previews when it runs, and opens once made', async ({ page }) => {
  await page.goto('/?token=e2e#/s/new');
  await page.getByRole('combobox', { name: 'Repeats' }).selectOption('weekly');
  await expect(page.getByRole('textbox', { name: 'cron' })).toHaveValue('0 9 * * 1');
  // The mock describes every cron with its example.
  await expect(page.getByText(/next:/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('textbox', { name: /Name/ }).fill('Friday review');
  await page.getByRole('textbox', { name: /Prompt for Claude/ }).fill('What did I finish?');
  await page.getByRole('button', { name: 'Create schedule' }).click();
  await expect(page).toHaveURL(/#\/s\/\d+$/);
});
