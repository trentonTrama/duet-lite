import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('Markdown passes axe, shows HTML as text, and links a TODO in place', async ({ page }) => {
  await page.goto('/#/ui');
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Markdown' }) });
  await expect(section.getByRole('heading', { name: 'Workshop plan' })).toBeVisible();
  await expect(section.getByText('<b>not bold</b>', { exact: false })).toBeVisible();
  await expect(section.locator('b')).toHaveCount(0);
  const results = await new AxeBuilder({ page }).include('section:last-of-type').analyze();
  expect(results.violations).toEqual([]);
  await section.getByRole('link', { name: '#12' }).click();
  await expect(page).toHaveURL(/#\/t\/12$/);
});
