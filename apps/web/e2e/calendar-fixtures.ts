import type { Page } from '@playwright/test';

/**
 * Turns off syncing a week as it opens (`calendarSyncMinutes: 0`), and answers any sync started
 * anyway here, so the calendar's tests never leave a sync running in the mock others share.
 */
export async function noAutoSync(page: Page) {
  await page.route('**/api/settings', async (route) => {
    try {
      const response = await route.fetch();
      const settings = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ json: { ...settings, calendarSyncMinutes: 0 } });
    } catch {
      // Still out as the test ends ("route.fetch: Test ended"): nothing waits for it any more.
    }
  });
  await page.route('**/api/calendar-syncs**', (route) =>
    route.request().method() === 'GET'
      ? route.fallback()
      : route.fulfill({ status: 409, json: { error: { code: 'conflict', message: 'Not here' } } }),
  );
}
