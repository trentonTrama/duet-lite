import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock's sample TODOs: #12 with its sub-TODOs #13 (running) and #14 (done).
test('the sidebar lists the TODOs, filters them, and opens one', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('list', { name: 'TODOs' });
  const offsite = list.getByRole('link', { name: /#12/ });
  await expect(offsite).toContainText('Plan the team offsite');
  await expect(offsite).toContainText('2 open questions');
  const kids = page.getByRole('list', { name: 'Sub-TODOs of #12' });
  await expect(kids.getByRole('link', { name: /Compare three venues/ })).toBeVisible();
  await expect(page.getByText('1 more not shown by this filter')).toBeVisible();
  expect((await new AxeBuilder({ page }).include('aside').analyze()).violations).toEqual([]);

  await page.getByRole('radio', { name: 'Done' }).check({ force: true });
  await expect(kids.getByRole('link', { name: /Draft the invitation email/ })).toBeVisible();
  await expect(offsite).toHaveCSS('opacity', '0.6');

  await page.getByRole('radio', { name: 'All' }).check({ force: true });
  await page.getByRole('searchbox', { name: 'Filter TODOs' }).fill('survey');
  await list.getByRole('link', { name: /Summarize the customer survey/ }).click();
  await expect(page).toHaveURL(/#\/t\/15$/);
  await expect(list.getByRole('link', { name: /#15/ })).toHaveAttribute('aria-current', 'page');
});

test('the list stays only on the TODO pages', async ({ page }) => {
  await page.goto('/#/c');
  await expect(page.getByRole('list', { name: 'TODOs' })).toHaveCount(0);
});
