import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the conversations are listed in the sidebar, and one opens', async ({ page }) => {
  await page.goto('/#/conversations');
  await expect(page.getByRole('heading', { level: 1, name: 'Conversations' })).toBeVisible();
  const list = page.getByRole('region', { name: 'Conversations' });
  const first = list.getByRole('link', { name: /Ideas for a spring event/ });
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/#\/conversations\/5$/);
  await expect(first).toHaveAttribute('aria-current', 'page');
});

test('the archived ones are behind a filter', async ({ page }) => {
  await page.goto('/#/conversations');
  const list = page.getByRole('region', { name: /Conversations|Archived/ });
  await list.getByRole('button', { name: 'Archived' }).click();
  await expect(list.getByRole('heading', { name: 'Archived' })).toBeVisible();
  await list.getByRole('button', { name: 'Archived' }).click();
  await expect(list.getByRole('link', { name: /Ideas for a spring event/ })).toBeVisible();
});

test('the conversation list passes axe', async ({ page }) => {
  await page.goto('/#/conversations');
  await expect(page.getByRole('link', { name: /Ideas for a spring event/ })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
