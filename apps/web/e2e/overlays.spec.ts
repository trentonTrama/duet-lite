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
  // Done fading in, or axe measures colors half-way.
  await expect(dialog).toHaveCSS('opacity', '1');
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
  // Focus scrolls the button into view, and the scroll arrives after the menu has opened.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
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

test('a menu in a scrolling box isn’t clipped by it, and opens above when there’s no room below', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  const more = page.getByRole('button', { name: 'More actions' });
  // Put the button near the bottom of the window, inside a box that hides what overflows it.
  await more.evaluate((el) => {
    const box = el.closest('section');
    if (box) box.style.overflow = 'hidden';
    el.scrollIntoView({ block: 'end' });
  });
  await more.click();
  const menu = page.getByRole('menu');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeInViewport({ ratio: 1 });
  const [menuBox, buttonBox] = [await menu.boundingBox(), await more.boundingBox()];
  expect(menuBox && buttonBox && menuBox.y + menuBox.height <= buttonBox.y).toBe(true);
});

test('a toast is read out and goes', async ({ page }) => {
  await page.getByRole('button', { name: 'Show a toast' }).click();
  const note = page.getByText('Marked unread');
  await expect(note).toBeVisible();
  await expect(note).toBeHidden({ timeout: 6000 });
});

test('a tooltip shows on focus, passes axe, and Escape hides it', async ({ page }) => {
  // Focus scrolls Back into view, and that scroll arrives after the tooltip shows.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.getByRole('main').getByRole('button', { name: 'Back', exact: true }).focus();
  const tip = page.getByRole('tooltip', { name: 'Back (⌘[)' });
  await expect(tip).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('a toast shown over an open dialog is seen and read out', async ({ page }) => {
  await page.getByRole('button', { name: 'Rename TODO' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename TODO' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  // The page's own region is under the scrim and inert; the dialog's is on top and read out.
  const note = dialog.getByText('Can’t save: the server isn’t answering');
  await expect(note).toBeVisible();
  // Nothing covers it. Hit testing skips what the pointer passes through, as a toast does, so
  // that's turned off for the check.
  await note.evaluate((el) => {
    if (el.parentElement) el.parentElement.style.pointerEvents = 'auto';
  });
  const box = await note.boundingBox();
  const onTop = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.textContent ?? '',
    [(box?.x ?? 0) + 4, (box?.y ?? 0) + 4],
  );
  expect(onTop).toBe('Can’t save: the server isn’t answering');
  await expect(note.locator('..')).toHaveAttribute('aria-live', 'polite');
});

test('a click doesn’t pop a tooltip up at once', async ({ page }) => {
  await page.getByRole('main').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('tooltip')).toBeHidden();
});

test('tabs move with the arrow keys', async ({ page }) => {
  await page.getByRole('tab', { name: /Thread/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Artifacts/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('tabpanel', { name: 'Artifacts 2', exact: true })).toHaveText(
    'An agenda and a budget.',
  );
});
