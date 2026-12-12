import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const pending = {
  id: 1,
  runId: 95,
  taskId: 18,
  meetingId: null,
  conversationId: null,
  sentByRunId: null,
  tool: 'mcp__slack__send_message',
  input: { channel: '#team-offsite', text: 'Here are the three venues we liked.' },
  reason: 'sends a message',
  status: 'pending',
  note: null,
  createdAt: '2026-12-10T14:00:00Z',
  decidedAt: null,
  sentAt: null,
};

test('an approval goes out only after the exact call is seen and confirmed', async ({ page }) => {
  // Faked, so the shared mock is never approved and every run starts from a pending call.
  await page.route('**/api/tasks/18/approvals*', (route) => route.fulfill({ json: [pending] }));
  const patches: unknown[] = [];
  await page.route('**/api/approvals/1*', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    patches.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...pending, status: 'approved' } });
  });

  await page.goto('/?token=e2e-token#/t/18/approvals');
  await expect(page.getByLabel('Exactly what would be sent')).toContainText(
    'Here are the three venues we liked.',
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Approve & send' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send this exactly as shown?' });
  await expect(dialog.getByLabel('Exactly what would be sent')).toContainText('#team-offsite');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // Mid-fade, every color is between two tokens, and axe reads that as poor contrast.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(patches).toEqual([]);

  await page.getByRole('button', { name: 'Approve & send' }).click();
  await dialog.getByRole('button', { name: 'Yes, send it' }).click();
  await expect(page.getByText('Approved: sending')).toBeVisible();
  expect(patches).toEqual([{ status: 'approved' }]);
});
