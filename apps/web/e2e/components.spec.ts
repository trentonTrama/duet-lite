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
  // The rule above passes on a fallback font too: check the bundled files really loaded.
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return ['16px "Space Grotesk"', '12px "IBM Plex Mono"'].map((font) =>
      document.fonts.check(font),
    );
  });
  expect(loaded).toEqual([true, true]);
});

test('a class on a heading beats the design system’s base rules', async ({ page }) => {
  await page.goto('/#/ui');
  // The section headings are `text-muted`. Loaded unlayered, the base rule for h2 would make them
  // ink-900 whatever their class.
  await expect(page.getByRole('heading', { name: 'Buttons', exact: true })).toHaveCSS(
    'color',
    'rgb(101, 110, 120)',
  );
});

test('a tag toggles from the keyboard', async ({ page }) => {
  await page.goto('/#/ui');
  const tag = page.getByRole('button', { name: 'Backend' });
  await expect(tag).toHaveAttribute('aria-pressed', 'false');
  await tag.focus();
  await page.keyboard.press('Enter');
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
});

test('a pressed control keeps its focus ring', async ({ page }) => {
  await page.goto('/#/ui');
  // A key first, so the browser shows focus rings, then straight to Send, past the layout.
  await page.keyboard.press('Tab');
  const send = page.getByRole('button', { name: 'Send' });
  await send.focus();
  await expect(send).toBeFocused();
  await page.keyboard.down(' ');
  // The 3px ring in accent-500 at 75%, next to the letterpress inset that replaces the resting
  // shadow. The color counts: a ring that lost it would still be a 3px shadow.
  await expect(send).toHaveCSS(
    'box-shadow',
    /inset.*color\(srgb 0\.73\d* 0\.21\d* 0\.07\d* \/ 0\.75\) 0px 0px 0px 3px/,
  );
  await page.keyboard.up(' ');
});

test('a link in a sentence matches its text and is underlined', async ({ page }) => {
  await page.goto('/#/ui');
  const link = page.getByRole('button', { name: 'Try again' });
  const line = await link.evaluate((el) =>
    el.parentElement ? getComputedStyle(el.parentElement).fontSize : '',
  );
  await expect(link).toHaveCSS('font-size', line);
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await expect(link).toHaveCSS('white-space', 'normal');
});

test('a press eases its move as well as its colors', async ({ page }) => {
  await page.goto('/#/ui');
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCSS(
    'transition-property',
    /\btranslate\b/,
  );
});
