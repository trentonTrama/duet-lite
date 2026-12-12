import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock, whose answers are the spec's examples: memories 21 to 23, 22 to review.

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
