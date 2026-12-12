import { expect, test } from '@playwright/test';

test('the app follows live events from the start', async ({ page }) => {
  const events = page.waitForRequest('**/api/events');
  await page.goto('/');
  expect((await events).headers()['accept']).toContain('text/event-stream');
});

test('a dropped stream is noticed at once, and picked up again', async ({ page }) => {
  // A stream that ends after it opens, asking to be tried again soon, so it drops often; and a
  // server that can be taken away.
  let down = false;
  await page.route('**/api/events', (route) =>
    down
      ? route.abort()
      : route.fulfill({
          headers: { 'content-type': 'text/event-stream' },
          body: 'retry: 500\n\n: connected\n\n',
        }),
  );
  await page.route('**/api/health', (route) =>
    down ? route.fulfill({ status: 503, body: '{}' }) : route.fallback(),
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'TODOs', level: 1 })).toBeVisible();
  const alert = page.getByRole('alert');
  await expect(alert).toBeEmpty();

  // The server goes: the app says so when the stream drops, without waiting for its next check
  // (30 seconds away).
  down = true;
  await expect(alert).toHaveText(/Can’t reach duet-lite/, { timeout: 8_000 });

  // It's back: the stream reconnects by itself, and everything is read again.
  down = false;
  await expect(alert).toBeEmpty({ timeout: 8_000 });
});
