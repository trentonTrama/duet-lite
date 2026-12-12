import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock, whose answers are the spec's examples: memories 21 to 23, 22 to review.

const memory21 = {
  projectId: null,
  taskId: null,
  title: 'Prefers short emails',
  body: 'Three sentences at most.',
  kind: 'preference',
  status: 'active',
  author: 'user',
  isPinned: true,
  isReviewed: true,
  createdAt: '2026-10-01T09:00:00Z',
  updatedAt: '2026-10-01T09:00:00Z',
};

test('the sidebar lists memories and filters the ones to review', async ({ page }) => {
  await page.goto('/#/mem');
  await expect(page.getByRole('heading', { level: 1, name: 'Context & memory' })).toBeVisible();
  const list = page.getByRole('list', { name: 'Memories' });
  await expect(list.getByRole('link', { name: /Prefers short emails/ })).toBeVisible();
  await expect(list.getByRole('link', { name: /Old office address/ })).toBeHidden();
  await page.getByRole('button', { name: /^To review/ }).click();
  await expect(list.getByRole('link')).toHaveCount(1);
  await expect(list.getByRole('link', { name: /Priya Shah/ })).toContainText('New');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('About me is shown and saved, and auto-save can be turned off', async ({ page }) => {
  await page.goto('/?token=e2e#/mem');
  const about = page.getByRole('region', { name: 'About me' });
  await expect(about).toContainText('I run the events team.');
  await about.getByRole('button', { name: 'Edit' }).click();
  const text = about.getByRole('textbox', { name: 'About me' });
  await text.fill('I run the events team. Keep it short.');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await text.press('ControlOrMeta+Enter');
  await expect(page.getByText('Saved: Claude gets it from the next message')).toBeVisible();
  const turnedOff = page.waitForRequest(
    (request) => request.method() === 'PATCH' && request.url().endsWith('/api/settings'),
  );
  await page.getByRole('switch', { name: 'Let Claude save memories as it works' }).click();
  expect((await turnedOff).postDataJSON()).toEqual({ isMemoryAutoSaveOn: false });
});

test('a memory to review is kept from the page', async ({ page }) => {
  // The shared mock keeps what's saved: answered here, so the memory stays to review for others.
  let sent: unknown = null;
  await page.route(/\/api\/memories\/\d+$/, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    sent = route.request().postDataJSON();
    await route.fulfill({
      json: {
        id: 22,
        projectId: 3,
        taskId: 12,
        title: 'Priya Shah (operations)',
        body: 'Approves travel spending.',
        kind: 'person',
        status: 'active',
        author: 'claude',
        isPinned: false,
        isReviewed: true,
        createdAt: '2026-12-10T15:00:00Z',
        updatedAt: '2026-12-10T15:00:00Z',
      },
    });
  });
  await page.goto('/?token=e2e#/mem');
  const queue = page.getByRole('list', { name: 'To review' });
  await queue.getByRole('button', { name: /Keep/ }).first().click();
  await expect.poll(() => sent).toEqual({ isReviewed: true });
});

test('a memory opens from the list with what it is, and the preview shows what Claude gets', async ({
  page,
}) => {
  await page.goto('/#/mem');
  await page
    .getByRole('list', { name: 'Memories' })
    .getByRole('link', { name: /Priya Shah/ })
    .click();
  await expect(page).toHaveURL(/#\/mem\/22$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Priya Shah (operations)' }),
  ).toBeVisible();
  await expect(page.getByText('Claude saved or changed this. Is it right?')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('link', { name: 'About me & settings' }).click();
  await page.getByRole('button', { name: /See exactly what Claude gets/ }).click();
  const preview = page.getByRole('dialog', { name: 'What Claude gets on every run' });
  await expect(preview.getByLabel('What Claude gets')).toContainText('About the user');
  await expect(preview).toHaveCSS('opacity', '1');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('New memory opens its page once saved', async ({ page }) => {
  // The shared mock keeps what's saved: answered here, so the list stays as others expect it.
  await page.route(/\/api\/memories$/, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: { ...memory21, id: 21 } })
      : route.fallback(),
  );
  await page.goto('/?token=e2e#/mem/new');
  await page.getByRole('textbox', { name: /Title/ }).fill('Venue contact');
  await page.getByRole('textbox', { name: 'What to remember' }).fill('Call before noon.');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Save memory' }).click();
  await expect(page).toHaveURL(/#\/mem\/21$/);
});
