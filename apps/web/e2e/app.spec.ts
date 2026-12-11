import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the app opens and reaches the API through the proxy', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'duet-lite' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(/^Connected, API \S+$/);
});

test('the app has no accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText(/Connected/);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

// `/api/events` goes to its own port when mocking. If the proxy rules were reordered, `/api` would
// send it to the API mock, which also answers `text/event-stream` but with an empty body: only the
// events server starts its stream with `: connected`.
test('live events reach the app through the proxy', async ({ baseURL }) => {
  const abort = new AbortController();
  const response = await fetch(`${baseURL ?? ''}/api/events`, { signal: abort.signal });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  const reader = response.body?.getReader();
  const first = await reader?.read();
  abort.abort();
  expect(new TextDecoder().decode(first?.value)).toMatch(/^: connected/);
});
