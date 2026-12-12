import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/#/ui');
});

test('a dialog traps focus, passes axe, and gives focus back when Escape closes it', async ({
  page,
}) => {
  const opener = page.getByRole('button', { name: 'Rename TODO' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Rename TODO' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  // The page behind is inert: Tab reaches the dialog's own controls and, past the last, the
  // browser's own toolbar, as a native modal does, but never a control on the page.
  const reached = new Set<string>();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    reached.add(
      await dialog.evaluate((el) => {
        const active = document.activeElement;
        if (!active || active === document.body) return 'outside the page';
        return el.contains(active) ? (active.getAttribute('aria-label') ?? active.tagName) : 'page';
      }),
    );
  }
  expect(reached).not.toContain('page');
  expect(reached).toContain('Close');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('a press on the scrim closes a dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename TODO' }).click();
  await page.mouse.click(8, 8);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('a menu works from the keyboard and passes axe open', async ({ page }) => {
  const more = page.getByRole('button', { name: 'More actions' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Mark unread' })).toBeFocused();
  const results = await new AxeBuilder({ page }).include('[role="menu"]').analyze();
  expect(results.violations).toEqual([]);
  // Down past the disabled item, to Delete.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(more).toBeFocused();
  await expect(page.getByText('Last: Deleted')).toBeVisible();
});
