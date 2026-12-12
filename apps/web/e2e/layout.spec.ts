import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Every page, by today's address where there is one, and the heading it opens on.
const pages: [string, string][] = [
  ['#/', 'TODOs'],
  ['#/t/12', 'TODO #12'],
  ['#/t/12/c/3', 'TODO #12'],
  ['#/t/12/artifacts', 'TODO #12'],
  ['#/t/12/a/drafts/plan.md', 'TODO #12'],
  ['#/t/12/links', 'TODO #12'],
  ['#/t/12/approvals', 'TODO #12'],
  ['#/conversations', 'Conversations'],
  ['#/conversations/4', 'Conversation'],
  ['#/agents', 'Agents'],
  ['#/c', 'Calendar'],
  ['#/c/7', 'Meeting'],
  ['#/p', 'Projects'],
  ['#/p/new', 'New project'],
  ['#/p/3', 'Project'],
  ['#/s', 'Scheduled'],
  ['#/s/new', 'New schedule'],
  ['#/s/3', 'Schedule'],
  ['#/prompts', 'Prompts'],
  ['#/mem', 'Memory'],
  ['#/mem/new', 'New memory'],
  ['#/mem/3', 'Memory'],
  ['#/settings', 'Settings'],
];

test('every route has a page in the layout, and passes axe', async ({ page }) => {
  for (const [address, title] of pages) {
    await page.goto(`/${address}`);
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
  }
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('an address that isn’t a page says so, inside the layout', async ({ page }) => {
  await page.goto('/#/nowhere');
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to your TODOs' }).click();
  await expect(page.getByRole('heading', { name: 'TODOs', level: 1 })).toBeVisible();
});

test('the sidebar marks the current section, a TODO’s included', async ({ page }) => {
  await page.goto('/#/t/12/links');
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await expect(sections.getByRole('link', { name: 'Tasks' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await sections.getByRole('link', { name: 'Calendar' }).click();
  await expect(page).toHaveURL(/#\/c$/);
  await expect(sections.getByRole('link', { name: 'Calendar' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(sections.getByRole('link', { name: 'Tasks' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the token is taken out of the address and kept', async ({ page }) => {
  await page.goto('/?token=test-token-123#/c');
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();
  expect(page.url()).not.toContain('token');
  expect(page.url()).toMatch(/#\/c$/);
  expect(await page.evaluate(() => localStorage.getItem('duet-token'))).toBe('test-token-123');
});

test('Back and Forward go through this tab’s pages, from the buttons and ⌘[ ⌘]', async ({
  page,
}) => {
  await page.goto('/');
  const back = page.getByRole('button', { name: 'Back', exact: true });
  const forward = page.getByRole('button', { name: 'Forward', exact: true });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await sections.getByRole('link', { name: 'Calendar' }).click();
  await sections.getByRole('link', { name: 'Projects' }).click();
  await back.click();
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();
  await expect(forward).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+]');
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await expect(forward).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+[');
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();
});

test('the less used pages are in the header’s menu', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'More pages' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('a lost API is shown over every page, and found again', async ({ page }) => {
  let down = true;
  await page.route('**/api/health', (route) =>
    down ? route.fulfill({ status: 503, body: '{}' }) : route.fallback(),
  );
  await page.goto('/#/p');
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(/Can’t reach duet-lite/, { timeout: 10_000 });
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  down = false;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(alert).toBeEmpty();
});
