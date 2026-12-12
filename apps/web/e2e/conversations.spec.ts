import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// What a test made on the shared mock, taken away after it whether it passed or not.
const cleanups: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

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
  // A TODO that came out of it.
  await expect(
    page.getByRole('region', { name: 'TODOs from it' }).getByRole('link', {
      name: 'Find venues for a spring event',
    }),
  ).toHaveAttribute('href', '/#/t/16');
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
  cleanups.push(() =>
    request.delete(`/api/conversations/${String(id)}`, { headers: { 'X-Duet-Token': 'e2e' } }),
  );
  await page.goto(`/?token=e2e#/conversations/${String(id)}`);
  await expect(page.getByText('No messages yet. Write the first one below.')).toBeVisible();
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('What should we do first?');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await expect(
    page.getByRole('list', { name: 'Messages' }).getByText('What should we do first?'),
  ).toBeVisible();
});

test('start a conversation with two agents, tag a TODO, and mention one', async ({
  page,
  request,
}) => {
  // So axe checks the dialog once it's shown, not halfway through fading in.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?token=e2e#/conversations');
  await page.getByRole('main').getByRole('button', { name: 'New conversation' }).click();
  const dialog = page.getByRole('dialog', { name: 'New conversation' });
  await expect(dialog.getByRole('checkbox', { name: /Claude/ })).toBeChecked();
  await dialog.getByRole('checkbox', { name: /Researcher/ }).check();
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Venues for the spring event');
  expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Start' }).click();

  await expect(page).toHaveURL(/#\/conversations\/\d+$/);
  const id = /(\d+)$/.exec(page.url())?.[1] ?? '';
  // Deleted even if the test fails, so the shared mock doesn't fill up.
  cleanups.push(() =>
    request.delete(`/api/conversations/${id}`, { headers: { 'X-Duet-Token': 'e2e' } }),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'Venues for the spring event' }),
  ).toBeVisible();
  await expect(page.getByText('You · @claude · @researcher')).toBeVisible();

  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  const tagDialog = page.getByRole('dialog', { name: 'Tag this conversation' });
  await tagDialog
    .getByRole('combobox', { name: 'TODO' })
    .selectOption({ label: 'Compare three venues' });
  await tagDialog.getByRole('button', { name: 'Tag', exact: true }).click();
  // The page behind it is inert until it's closed.
  await expect(tagDialog).toBeHidden();
  await expect(
    page
      .getByRole('list', { name: 'Tags' })
      .getByRole('link', { name: 'TODO: Compare three venues' }),
  ).toBeVisible();

  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('@res');
  await expect(page.getByRole('option', { name: /Researcher/ })).toBeVisible();
  await box.press('Enter');
  await expect(box).toHaveValue('@researcher ');
  await box.pressSequentially('how much do small venues cost?');
  await box.press('Enter');
  await expect(
    page
      .getByRole('list', { name: 'Messages' })
      .getByText('@researcher how much do small venues cost?'),
  ).toBeVisible();
});
