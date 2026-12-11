import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the shared components pass axe, contrast included', async ({ page }) => {
  await page.goto('/#/ui');
  await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('the design system is loaded: its fonts and paper', async ({ page }) => {
  await page.goto('/#/ui');
  const body = page.locator('body');
  await expect(body).toHaveCSS('font-family', /Space Grotesk/);
  await expect(body).toHaveCSS('background-color', 'rgb(245, 241, 232)');
});

test('a tag toggles from the keyboard', async ({ page }) => {
  await page.goto('/#/ui');
  const tag = page.getByRole('button', { name: 'Backend' });
  await expect(tag).toHaveAttribute('aria-pressed', 'false');
  await tag.focus();
  await page.keyboard.press('Enter');
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
});
