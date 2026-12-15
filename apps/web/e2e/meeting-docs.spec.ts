import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { answer, noAutoSync } from './calendar-fixtures.ts';

// Meeting 1 was on Tuesday 8 December 2026; it's Friday the 11th. It has a summary (4) and a
// transcript (5). Writes are answered here, so the mock other tests share stays as it is.
test.use({ timezoneId: 'America/New_York', locale: 'en-GB' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T08:30:00Z'));
  await noAutoSync(page);
  await page.route('**/api/documents/*/content', (route) => {
    const id = /documents\/(\d+)/.exec(route.request().url())?.[1];
    const text = id === '4' ? '# Summary\n\nWe picked Lisbon.' : '# Transcript\n\nSam: Lisbon?';
    return route.fulfill({ contentType: 'text/markdown', body: text });
  });
});

const main = (page: Page) => page.getByRole('main');

test('after the meeting its summary comes first, then its action items, and passes axe', async ({
  page,
}) => {
  await page.goto('/#/c/1');
  const tabs = main(page).getByRole('tablist', { name: 'Meeting' });
  await expect(tabs.getByRole('tab')).toHaveText([
    'Summary',
    /^Action items/,
    'Agenda',
    'Transcript',
    'Conversations',
    /^Artifacts/,
  ]);
  await expect(tabs.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
  await expect(main(page).getByRole('heading', { name: 'Summary' })).toBeVisible();
  await expect(main(page).getByText('We picked Lisbon.')).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await tabs.getByRole('tab', { name: 'Transcript' }).click();
  await expect(main(page).getByText('Sam: Lisbon?')).toBeVisible();
});

test('before a meeting its agenda comes first', async ({ page }) => {
  await page.goto('/#/c/2');
  const tabs = main(page).getByRole('tablist', { name: 'Meeting' });
  await expect(tabs.getByRole('tab').first()).toHaveText('Agenda');
  await expect(tabs.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
});

test('a document is edited in place, and ⌘↵ saves it', async ({ page }) => {
  const sent = await answer(page, '**/api/documents/4', 'PATCH', { id: 4 });
  await page.goto('/#/c/1');
  await main(page).getByRole('button', { name: 'Edit' }).click();
  const editor = main(page).getByRole('textbox', { name: 'Edit summary.md' });
  // Once saved, the page may read the content again: answer with what was saved, as the server
  // would, not the shared mock's unchanged copy.
  await page.route('**/api/documents/4/content', (route) =>
    sent.length
      ? route.fulfill({ contentType: 'text/markdown', body: '# Summary\n\nWe picked Porto.' })
      : route.fallback(),
  );
  await editor.fill('# Summary\n\nWe picked Porto.');
  await editor.press('ControlOrMeta+Enter');
  await expect(main(page).getByText('We picked Porto.')).toBeVisible();
  expect(sent).toEqual([
    { content: '# Summary\n\nWe picked Porto.', lastSeenAt: '2026-12-10T15:00:00Z' },
  ]);
});

test('Esc leaves the editor without saving', async ({ page }) => {
  const sent = await answer(page, '**/api/documents/4', 'PATCH');
  await page.goto('/#/c/1');
  await main(page).getByRole('button', { name: 'Edit' }).click();
  const editor = main(page).getByRole('textbox', { name: 'Edit summary.md' });
  await editor.fill('Something else');
  // The other tabs wait while there's an edit, so switching can't lose it.
  await expect(main(page).getByRole('tab', { name: 'Transcript' })).toBeDisabled();
  await editor.press('Escape');
  await expect(main(page).getByRole('tab', { name: 'Transcript' })).toBeEnabled();
  await expect(main(page).getByText('We picked Lisbon.')).toBeVisible();
  expect(sent).toEqual([]);
});

test('a document changed meanwhile isn’t overwritten', async ({ page }) => {
  await page.route('**/api/documents/4', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 409, json: { error: { code: 'conflict', message: 'Changed' } } })
      : route.fallback(),
  );
  await page.goto('/#/c/1');
  await main(page).getByRole('button', { name: 'Edit' }).click();
  await main(page).getByRole('textbox', { name: 'Edit summary.md' }).fill('Mine');
  await main(page).getByRole('button', { name: 'Save' }).click();
  await expect(main(page).getByRole('alert')).toContainText(
    'summary.md changed while you were editing.',
  );
  await expect(main(page).getByRole('button', { name: 'Save' })).toBeDisabled();
  await main(page).getByRole('button', { name: 'Take the new version' }).click();
  await expect(main(page).getByRole('textbox', { name: 'Edit summary.md' })).toHaveValue(
    '# Summary\n\nWe picked Lisbon.',
  );
});

test('a pasted transcript is saved to the meeting, then summarized', async ({ page }) => {
  const added = await answer(page, '**/api/meetings/1/documents', 'POST', { id: 20 });
  const runs = await answer(page, '**/api/meetings/1/runs', 'POST', { id: 99 });
  await page.goto('/#/c/1');
  await main(page).getByRole('button', { name: 'Paste transcript or notes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Paste the transcript or your notes' });
  await dialog.getByRole('button', { name: 'Summarize' }).click();
  await expect(dialog.getByText('Paste or type something first')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Transcript or notes' }).fill('Sam: Porto, then.');
  await dialog.getByRole('button', { name: 'Summarize' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Claude is on it…')).toBeVisible();
  expect(added).toEqual([
    { kind: 'transcript', name: 'pasted-20261211-083000.md', content: 'Sam: Porto, then.' },
  ]);
  expect(runs).toEqual([{ kind: 'summary' }]);
});

test('a meeting with no documents says what to do', async ({ page }) => {
  await page.goto('/#/c/3');
  await expect(
    main(page).getByText('No agenda, prep or summary yet.', { exact: false }),
  ).toBeVisible();
});

test('the open tab is in the address, so it survives a reload', async ({ page }) => {
  await page.goto('/#/c/1');
  await main(page).getByRole('tab', { name: 'Transcript' }).click();
  await expect(page).toHaveURL(/\/c\/1\?tab=transcript$/);
  await page.reload();
  await expect(main(page).getByRole('tab', { name: 'Transcript' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(main(page).getByText('Sam: Lisbon?')).toBeVisible();
});

test('the Artifacts tab lists the meeting’s files and opens one in the address', async ({
  page,
}) => {
  await page.goto('/#/c/1');
  await main(page)
    .getByRole('tab', { name: /^Artifacts/ })
    .click();
  const list = main(page).getByRole('region', { name: 'Artifacts' });
  // Plain, not vermilion: the meeting's main action is Summarize.
  await expect(list.getByRole('button', { name: 'New artifact' })).toBeVisible();
  await list.getByRole('link', { name: /summary\.md/ }).click();
  await expect(page).toHaveURL(/\/c\/1\?tab=artifacts&a=summary\.md$/);
  await page.reload();
  await expect(main(page).getByText('We picked Lisbon.')).toBeVisible();
  await expect(main(page).getByRole('tab', { name: /^Artifacts/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('a tab the meeting doesn’t have opens the first one', async ({ page }) => {
  await page.goto('/#/c/1?tab=prep');
  await expect(main(page).getByRole('tab', { name: 'Summary' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('documents that can’t be loaded say so, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/meetings/1/documents', (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: 'internal' } } }) : route.fallback(),
  );
  await page.goto('/#/c/1');
  await expect(main(page).getByText('Couldn’t load the meeting’s documents.')).toBeVisible({
    timeout: 10_000,
  });
  fail = false;
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(main(page).getByRole('tab', { name: 'Summary' })).toBeVisible();
});

test('an open editor doesn’t follow the user to another meeting', async ({ page }) => {
  await page.goto('/#/c/1');
  await main(page).getByRole('button', { name: 'Edit' }).click();
  await main(page).getByRole('textbox', { name: 'Edit summary.md' }).fill('Half done');
  await page.goto('/#/c/3');
  await page.goto('/#/c/1');
  await expect(main(page).getByRole('textbox', { name: 'Edit summary.md' })).toHaveCount(0);
});
