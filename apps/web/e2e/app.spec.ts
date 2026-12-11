import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the app opens and reaches the API through the proxy', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'duet-lite' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(/^Connected, API \S+$/);
});

test('the app has no accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText(/Connected/);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
