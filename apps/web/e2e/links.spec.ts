import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('a TODO’s links show where each came from, and save as links.md', async ({ page }) => {
  await page.goto('/?token=e2e-token#/t/12/links');
  const venues = page.getByRole('link', { name: /example\.com\/venues/ });
  await expect(venues).toHaveAttribute('href', 'https://example.com/venues');
  await expect(page.getByRole('link', { name: 'travel.md' })).toHaveAttribute(
    'href',
    '#/t/12/a/travel.md',
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // The mock may already have a links.md from an earlier run: either way it's written.
  const saved = page.waitForRequest(
    (request) =>
      (request.method() === 'POST' && request.url().endsWith('/api/tasks/12/documents')) ||
      (request.method() === 'PATCH' && /\/api\/documents\/\d+$/.test(request.url())),
  );
  await page.getByRole('button', { name: 'Save as links.md' }).click();
  expect((await saved).postDataJSON()).toMatchObject({
    content: '# Links\n\n- [https://example.com/venues](<https://example.com/venues>)\n',
  });
  await expect(page).toHaveURL(/#\/t\/12\/a\/links\.md$/);
});
