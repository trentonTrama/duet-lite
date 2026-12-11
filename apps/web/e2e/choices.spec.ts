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
  // The ring in accent-500 at 75%: a ring that lost its color would still be a 3px shadow.
  await expect(compact).toHaveCSS(
    'box-shadow',
    /color\(srgb 0\.73\d* 0\.21\d* 0\.07\d* \/ 0\.75\) 0px 0px 0px 3px/,
  );
});

test('an indeterminate checkbox shows a check, not a dash, once clicked', async ({ page }) => {
  const box = page.getByRole('checkbox', { name: 'Every TODO' });
  const [check, dash] = [
    box.locator('xpath=following-sibling::*[1]'),
    box.locator('xpath=following-sibling::*[2]'),
  ];
  await expect(dash).toHaveCSS('opacity', '1');
  await expect(check).toHaveCSS('opacity', '0');
  await box.click();
  await expect(box).toBeChecked();
  await expect(check).toHaveCSS('opacity', '1');
  await expect(dash).toHaveCSS('opacity', '0');
});

test('a box darkens while its row is hovered', async ({ page }) => {
  const box = page.getByRole('radio', { name: 'Notify me' });
  await expect(box).toHaveCSS('border-color', 'rgb(101, 110, 120)'); // ink-500
  await page.getByText('Notify me').hover();
  await expect(box).toHaveCSS('border-color', 'rgb(58, 65, 73)'); // ink-700
});
