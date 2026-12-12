import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the conversations are listed in the sidebar, and one opens', async ({ page }) => {
  await page.goto('/#/conversations');
  await expect(page.getByRole('heading', { level: 1, name: 'Conversations' })).toBeVisible();
  const list = page.getByRole('region', { name: 'Conversations' });
  const first = list.getByRole('link', { name: /Ideas for a spring event/ });
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/#\/conversations\/5$/);
  await expect(first).toHaveAttribute('aria-current', 'page');
});

test('the archived ones are behind a filter', async ({ page }) => {
  await page.goto('/#/conversations');
  const list = page.getByRole('region', { name: /Conversations|Archived/ });
  await list.getByRole('button', { name: 'Archived' }).click();
  await expect(list.getByRole('heading', { name: 'Archived' })).toBeVisible();
  await list.getByRole('button', { name: 'Archived' }).click();
  await expect(list.getByRole('link', { name: /Ideas for a spring event/ })).toBeVisible();
});

test('the conversation list passes axe', async ({ page }) => {
  await page.goto('/#/conversations');
  await expect(page.getByRole('link', { name: /Ideas for a spring event/ })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('a conversation shows its messages in the thread pattern', async ({ page }) => {
  await page.goto('/#/conversations/5');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Ideas for a spring event' }),
  ).toBeVisible();
  const messages = page.getByRole('list', { name: 'Messages' });
  await expect(messages.getByText('Morning workshops drew the most people.')).toBeVisible();
  await expect(messages.getByText('@researcher', { exact: true })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('a message is sent with Enter, and shows in the thread', async ({ page, request }) => {
  // Its own conversation, so the mock's shared examples stay as they are for other tests.
  const created = await request.post('/api/conversations', {
    headers: { 'X-Duet-Token': 'e2e' },
    data: { title: 'Plan the spring event', agentIds: [1] },
  });
  const { id } = (await created.json()) as { id: number };
  await page.goto(`/?token=e2e#/conversations/${String(id)}`);
  await expect(page.getByText('No messages yet. Write the first one below.')).toBeVisible();
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('What should we do first?');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await expect(
    page.getByRole('list', { name: 'Messages' }).getByText('What should we do first?'),
  ).toBeVisible();
  await request.delete(`/api/conversations/${String(id)}`, { headers: { 'X-Duet-Token': 'e2e' } });
});
