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
