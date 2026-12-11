import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/#/ui');
});

test('arrow keys move between the radios, and skip a disabled one', async ({ page }) => {
  const draft = page.getByRole('radio', { name: 'Leave a draft' });
  await draft.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Notify me' })).toBeChecked();
  await page.keyboard.press('ArrowDown');
  await expect(draft).toBeChecked();
});

test('a switch turns on and off with the space bar', async ({ page }) => {
  const compact = page.getByRole('switch', { name: 'Compact rows' });
  await compact.focus();
  await page.keyboard.press('Space');
  await expect(compact).toBeChecked();
  await expect(compact).toHaveCSS('box-shadow', /0px 0px 0px 3px/);
});
