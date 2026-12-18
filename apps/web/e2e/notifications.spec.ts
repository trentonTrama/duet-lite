import { expect, test } from '@playwright/test';

// The browser's notifications, allowed, with each one shown kept on the page to look at.
const fakeNotifications = () => {
  const shown: { title: string; click: () => void }[] = [];
  class FakeNotification {
    static permission = 'granted';
    static requestPermission = () => Promise.resolve('granted');
    onclick: (() => void) | null = null;
    constructor(title: string) {
      shown.push({ title, click: () => this.onclick?.() });
    }
    close() {
      // Nothing to take away.
    }
  }
  Object.assign(window, { Notification: FakeNotification, shownNotes: shown });
};

// The mock's run 98, on TODO 12, as the stream reports it once it's done.
const finished = {
  type: 'run',
  run: {
    id: 98,
    agentId: 1,
    taskId: 12,
    meetingId: null,
    conversationId: 1,
    scheduleId: null,
    promptId: null,
    approvalId: null,
    kind: 'reply',
    status: 'done',
    trigger: 'user',
    instructions: null,
    activity: null,
    sessionId: 'sess-12',
    contextTokens: 48200,
    costUsd: 0.12,
    usage: [
      {
        model: 'claude-sonnet-5-5',
        inputTokens: 1200,
        outputTokens: 2400,
        cacheReadTokens: 38000,
        cacheWriteTokens: 9000,
        costUsd: 0.12,
      },
    ],
    resume: null,
    error: null,
    changedDocumentIds: [],
    environment: null,
    createdAt: '2026-12-10T14:55:00Z',
    startedAt: '2026-12-10T14:55:01Z',
    finishedAt: '2026-12-10T15:00:00Z',
  },
};

test('turned on, a notification says Claude replied, and opens the answer', async ({ page }) => {
  await page.addInitScript(fakeNotifications);
  await page.goto('/#/c');
  // Off until you turn it on, as today.
  await page.getByRole('button', { name: 'Notify: off' }).click();
  await expect(page.getByRole('button', { name: 'Notify: all replies' })).toBeVisible();

  // Then Claude finishes on TODO 12, which isn't the page you're on.
  await page.route('**/api/events', (route) =>
    route.fulfill({
      headers: { 'content-type': 'text/event-stream' },
      body: `retry: 60000\n\nevent: run\ndata: ${JSON.stringify(finished)}\n\n`,
    }),
  );
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { shownNotes: { title: string }[] }).shownNotes.map(
          ({ title }) => title,
        ),
      ),
    )
    .toEqual(['Claude replied · #12 Plan the team offsite']);
  await page.evaluate(() => {
    (window as unknown as { shownNotes: { click: () => void }[] }).shownNotes[0]?.click();
  });
  await expect(page).toHaveURL(/#\/t\/12\/c\/1$/);
});

test('no button where the browser has no notifications', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { Notification: undefined });
  });
  await page.goto('/#/c');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await expect(page.getByRole('button', { name: /^Notify/ })).toHaveCount(0);
});
