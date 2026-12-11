import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/#/ui');
});

// The ring in accent-500 at 75%: a ring that lost its color would still be a 3px shadow.
const ring = /color\(srgb 0\.73\d* 0\.21\d* 0\.07\d* \/ 0\.75\) 0px 0px 0px 3px/;

test('a field shows the focus ring when clicked, not only from the keyboard', async ({ page }) => {
  const title = page.getByLabel('Title');
  await title.click();
  await expect(title).toHaveCSS('box-shadow', ring);
});

test('a disabled field fades its icon and doesn’t react to hover', async ({ page }) => {
  const field = page.getByLabel('Disabled');
  await field.hover({ force: true });
  await expect(field).toHaveCSS('border-color', 'rgb(131, 140, 150)'); // ink-400, as at rest
  const icon = field.locator('xpath=following-sibling::span[1]');
  await expect(icon).toHaveCSS('opacity', '0.5');
});

test('an invalid field stays red when hovered and focused', async ({ page }) => {
  const folder = page.getByLabel('Working folder');
  const red = 'rgb(209, 61, 86)'; // danger-500
  await folder.hover();
  await expect(folder).toHaveCSS('border-color', red);
  await folder.click();
  await expect(folder).toHaveCSS('border-color', red);
});
