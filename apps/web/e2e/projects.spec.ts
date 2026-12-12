import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock, whose answers are the spec's examples: projects OFF and KB.

test('the sidebar lists the projects, and one opens with its TODOs', async ({ page }) => {
  await page.goto('/#/p');
  const list = page.getByRole('list', { name: 'Projects' });
  await list.getByRole('link', { name: /Team offsite/ }).click();
  await expect(page).toHaveURL(/#\/p\/3$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Team offsite' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Plan the team offsite/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a context file opens in a preview', async ({ page }) => {
  await page.goto('/#/p/3');
  await page.getByRole('button', { name: /last-year\/recap\.md/ }).click();
  const preview = page.getByRole('dialog', { name: 'last-year/recap.md' });
  await expect(preview.getByRole('heading', { name: "Last year's offsite" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await preview.getByRole('button', { name: 'Close' }).first().click();
  await expect(preview).toBeHidden();
});

test('settings open in place, and a new project opens once made', async ({ page }) => {
  // Writes need the app's token; the mock takes any.
  await page.goto('/?token=e2e#/p/3');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'OFF settings' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Team offsite' })).toBeVisible();

  await page.goto('/#/p/new');
  await page.getByRole('textbox', { name: /Name/ }).fill('Website launch');
  await page.getByRole('button', { name: 'Create project' }).click();
  // The mock answers with its example, whatever its id.
  await expect(page).toHaveURL(/#\/p\/\d+$/);
});

test('a project list that fails to load says so', async ({ page }) => {
  await page.route('**/api/projects', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'internal', message: 'Disk full.', details: null } }),
    }),
  );
  await page.goto('/#/p');
  // After the app's usual retries.
  await expect(page.getByText('Disk full.')).toBeVisible({ timeout: 15_000 });
});
