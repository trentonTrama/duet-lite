import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('a TODO lists its artifacts and opens one', async ({ page }) => {
  await page.goto('/#/t/12/artifacts');
  const travel = page.getByRole('link', { name: /travel\.md/ });
  await expect(travel).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await travel.click();
  await expect(page).toHaveURL(/#\/t\/12\/a\/travel\.md$/);
  await expect(page.getByRole('heading', { name: 'Travel', exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('link', { name: 'All artifacts' }).click();
  await expect(page).toHaveURL(/#\/t\/12\/artifacts$/);
});

test('an HTML artifact opens in a sandbox that runs nothing', async ({ page }) => {
  await page.route('**/api/tasks/12/documents', (route) =>
    route.fulfill({
      json: [
        {
          id: 40,
          taskId: 12,
          meetingId: null,
          conversationId: null,
          kind: 'artifact',
          name: 'page.html',
          mediaType: 'text/html',
          size: 60,
          isText: true,
          createdAt: '2026-12-10T15:00:00Z',
          updatedAt: '2026-12-10T15:00:00Z',
        },
      ],
    }),
  );
  await page.route('**/api/documents/40/content', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<p id="hi">Hello</p><script>document.title = "ran"; parent.document.title = "ran"</script>',
    }),
  );
  await page.goto('/#/t/12/a/page.html');
  const frame = page.frameLocator('iframe[title="page.html"]');
  await expect(frame.locator('#hi')).toHaveText('Hello');
  await expect(page.locator('iframe[title="page.html"]')).toHaveAttribute('sandbox', '');
  expect(await page.title()).not.toBe('ran');
  // Nor inside the frame: its own title stays empty.
  expect(await frame.locator(':root').evaluate(() => document.title)).toBe('');
});

test('a new artifact is made where it belongs, and opens in the editor', async ({ page }) => {
  // Writes need the app's token; the mock takes any.
  await page.goto('/?token=e2e-token#/t/12/artifacts');
  await page.getByRole('button', { name: 'New artifact' }).click();
  // The mock keeps what's added, so each run needs a name of its own.
  const name = `packing-${String(Date.now())}`;
  await page.getByRole('textbox', { name: /File name/ }).fill(name);
  const created = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/api/tasks/12/documents'),
  );
  await page.getByRole('button', { name: 'Create' }).click();
  expect((await created).postDataJSON()).toEqual({
    name: `${name}.md`,
    content: `# ${name.replace('-', ' ')}\n\n`,
  });
  await expect(page).toHaveURL(new RegExp(`#/t/12/a/${name}\\.md$`));
  await expect(page.getByRole('textbox', { name: `Edit ${name}.md` })).toBeFocused();
});

test('a link elsewhere asks before it drops unsaved changes', async ({ page }) => {
  await page.goto('/?token=e2e-token#/t/12/a/travel.md');
  await page.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByRole('textbox', { name: 'Edit travel.md' });
  await editor.fill('Mine');
  const asked: string[] = [];
  page.once('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Calendar' })
    .click();
  await expect.poll(() => asked).toEqual(['Discard unsaved changes to this artifact?']);
  await expect(editor).toHaveValue('Mine');
  await expect(page).toHaveURL(/#\/t\/12\/a\/travel\.md$/);
});

test('a section of a document can be commented on, as a conversation of the TODO', async ({
  page,
}) => {
  await page.goto('/?token=e2e-token#/t/12/a/travel.md');
  // The mock keeps what's added, so the section may already have threads to show first.
  await page.getByRole('button', { name: /^(Comment on|Show \d+ comments? on) “Travel”$/ }).click();
  const another = page.getByRole('button', { name: 'New comment on this section' });
  if (await another.isVisible()) await another.click();
  const box = page.getByRole('textbox', { name: 'Comment on “Travel”' });
  await expect(box).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await box.fill('Is 8:00 early enough?');
  const created = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && request.url().endsWith('/api/tasks/12/conversations'),
  );
  await box.press('ControlOrMeta+Enter');
  expect((await created).postDataJSON()).toEqual({
    tags: [{ resource: 'document', resourceId: 1, section: 'Travel', quote: null }],
    body: 'Is 8:00 early enough?',
  });
});
