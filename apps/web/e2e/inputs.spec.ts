import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/#/ui');
});

test('a field shows the focus ring when clicked, not only from the keyboard', async ({ page }) => {
  const title = page.getByLabel('Title');
  await title.click();
  await expect(title).toHaveCSS('box-shadow', /0px 0px 0px 3px/);
});

test('an invalid field stays red when hovered and focused', async ({ page }) => {
  const folder = page.getByLabel('Working folder');
  const red = 'rgb(209, 61, 86)'; // danger-500
  await folder.hover();
  await expect(folder).toHaveCSS('border-color', red);
  await folder.click();
  await expect(folder).toHaveCSS('border-color', red);
});
