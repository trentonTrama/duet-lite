import { expect, test } from '@playwright/test';

test('the title counts what has something new, as today', async ({ page }) => {
  await page.goto('/');
  // Two TODOs in the mock have something new; no meeting does.
  await expect(page).toHaveTitle('(2) duet-lite');
});

test('Memory shows how many Claude saved for you to review', async ({ page }) => {
  await page.goto('/');
  const memory = page.getByRole('navigation', { name: 'Sections' }).getByRole('link', {
    name: 'Memory (1 to review)',
  });
  await expect(memory).toBeVisible();
  await expect(memory.getByTitle('1 saved by Claude to review')).toHaveText('1');
});
