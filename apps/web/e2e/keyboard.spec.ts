import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock's sample TODOs: #12 with its sub-TODOs, and #15.

test('⌘K jumps to a TODO by its number', async ({ page }) => {
  await page.goto('/#/c');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Jump to TODO' });
  await expect(palette).toHaveCSS('opacity', '1');
  const box = palette.getByRole('combobox', { name: 'TODO' });
  await expect(box).toBeFocused();
  await box.fill('#15');
  await expect(palette.getByRole('option').first()).toContainText('#15');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/t\/15$/);
  await expect(palette).toBeHidden();
});

test('the single keys of today’s app, outside a text field', async ({ page }) => {
  await page.goto('/#/');
  const list = page.getByRole('list', { name: 'TODOs' });
  await list.getByRole('link').first().waitFor();

  await page.keyboard.press('j');
  await expect(page).toHaveURL(/#\/t\/\d+$/);
  await expect(list.locator('[aria-current=page]')).toHaveCount(1);

  await page.keyboard.press('n');
  const form = page.getByRole('dialog', { name: 'New TODO' });
  await expect(form).toBeVisible();
  // In the form, letters are for typing.
  await page.keyboard.press('p');
  await expect(form.getByRole('textbox', { name: /Title/ })).toHaveValue('p');
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();

  await page.keyboard.press('q');
  const inbox = page.getByRole('dialog', { name: 'Open questions' });
  await expect(inbox).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Filter TODOs' })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.locator('#main').focus();

  for (const [key, address] of [
    ['p', /#\/p$/],
    ['m', /#\/c$/],
    ['r', /#\/mem$/],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page).toHaveURL(address);
  }
});
