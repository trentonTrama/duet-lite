// @vitest-environment jsdom
import type { Approval, ChangedEvent } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { holds } from '../../lib/live/holds.ts';
import { ConversationPage } from './components/ConversationPage.tsx';
import { agent, conversation, message } from './fixtures.ts';

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(cleanup);

// Invented, like the spec's examples.
const approval = (fields: Partial<Approval> = {}): Approval => ({
  id: 1,
  runId: 95,
  taskId: null,
  meetingId: null,
  conversationId: 5,
  sentByRunId: null,
  tool: 'mcp__slack__send_message',
  input: { channel: '#team-updates', text: 'The venue is booked for May 3.' },
  reason: 'sends a message',
  status: 'pending',
  note: null,
  createdAt: '2026-12-11T09:01:00Z',
  decidedAt: null,
  sentAt: null,
  ...fields,
});

const thread = [
  message({ body: 'Tell the team the venue is booked.' }),
  message({
    id: 102,
    author: 'agent',
    agentId: 1,
    runId: 95,
    body: 'I drafted the post. It waits for your yes.',
    createdAt: '2026-12-11T09:02:00Z',
  }),
];

function open(approvals: Approval[] | (() => Approval[]), over: Api = {}) {
  const list = typeof approvals === 'function' ? approvals : () => approvals;
  const calls = fakeApi({
    'GET /api/conversations/5': { body: conversation() },
    'GET /api/conversations/5/tasks': { body: [] },
    'GET /api/conversations/5/messages': { body: thread },
    'GET /api/conversations/5/approvals': () => ({ body: list() }),
    'GET /api/agents': { body: [agent()] },
    ...over,
  });
  const page = renderAt(<ConversationPage />, '/conversations/5', '/conversations/$conversationId');
  return { calls, ...page };
}
const card = (name = 'Approval: Post in Slack #team-updates') =>
  screen.findByRole('listitem', { name });

describe('an approval in its conversation', () => {
  it('shows where it was asked, among the messages by time', async () => {
    open([approval()]);
    const items = within(await screen.findByRole('list', { name: 'Messages' })).getAllByRole(
      'listitem',
    );
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      null,
      'Approval: Post in Slack #team-updates',
      null,
    ]);
    expect(within(items[1] as HTMLElement).getByText('sends a message')).toBeTruthy();
  });

  it.each([
    ['pending', {}, 'Pending', 'Waiting for you.'],
    ['approved', { status: 'approved' }, 'Sending', 'Approved. Sending it now.'],
    ['sent', { status: 'sent', sentAt: '2026-12-11T09:03:00Z' }, 'Sent', /^Sent /],
    [
      'rejected',
      { status: 'rejected', note: 'Wait for Friday' },
      'Rejected',
      'Rejected: Wait for Friday',
    ],
    ['failed', { status: 'failed' }, 'Failed', 'Not sent. It needs a new yes to try again.'],
  ] as const)('shows it %s', async (_, fields, label, line) => {
    open([approval(fields)]);
    const item = await card();
    expect(within(item).getByText(label)).toBeTruthy();
    expect(within(item).getByText(line)).toBeTruthy();
    // Retry only for a failed one; nothing is decided from the closed card.
    expect(within(item).queryByRole('button', { name: 'Retry' }) !== null).toBe(label === 'Failed');
    expect(within(item).queryByRole('button', { name: /^(Approve & send|Reject)$/ })).toBeNull();
  });

  it('changes its status live, as the approval’s events come', async () => {
    let now = approval();
    const { queryClient } = open(() => [now]);
    const item = await card();
    expect(within(item).getByText('Pending')).toBeTruthy();
    const event: ChangedEvent = {
      type: 'changed',
      change: 'updated',
      resource: 'approval',
      id: 1,
      taskId: null,
      meetingId: null,
      conversationId: 5,
    };
    for (const [next, label] of [
      [approval({ status: 'approved' }), 'Sending'],
      [approval({ status: 'sent', sentAt: '2026-12-11T09:03:00Z' }), 'Sent'],
    ] as const) {
      now = next;
      await queryClient.invalidateQueries({ predicate: (query) => holds(query.queryKey, event) });
      await waitFor(() => {
        expect(within(item).getByText(label)).toBeTruthy();
      });
    }
  });

  it('opens to the whole call, with Approve asking twice as the panel does', async () => {
    const text = 'A long post. '.repeat(60);
    const { calls } = open([approval({ input: { channel: '#team-updates', text } })], {
      'PATCH /api/approvals/1': { body: approval({ status: 'approved' }) },
    });
    const item = await card();
    fireEvent.click(within(item).getByRole('button', { name: /Post in Slack/ }));
    const call = within(item).getByLabelText('Exactly what would be sent');
    expect(JSON.parse(call.textContent)).toEqual({ channel: '#team-updates', text });
    fireEvent.click(within(item).getByRole('button', { name: 'Approve & send' }));
    const patched = () => calls.filter((call) => call.key.startsWith('PATCH'));
    expect(patched()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }));
    await waitFor(() => {
      expect(patched()).toEqual([{ key: 'PATCH /api/approvals/1', body: { status: 'approved' } }]);
    });
  });

  it('retries a failed one only through the same second ask', async () => {
    const { calls } = open([approval({ status: 'failed' })], {
      'PATCH /api/approvals/1': { body: approval({ status: 'approved' }) },
    });
    fireEvent.click(within(await card()).getByRole('button', { name: 'Retry' }));
    const dialog = screen.getByRole('dialog', { name: 'Send this exactly as shown?' });
    expect(within(dialog).getByLabelText('Exactly what would be sent')).toBeTruthy();
    expect(calls.some((call) => call.key.startsWith('PATCH'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls.some((call) => call.key.startsWith('PATCH'))).toBe(false);
  });

  it('keeps the messages when its approvals can’t be loaded', async () => {
    open([], { 'GET /api/conversations/5/approvals': { status: 500, body: {} } });
    expect(await screen.findByText('Couldn’t load this conversation’s approvals.')).toBeTruthy();
    expect(screen.getByText('Tell the team the venue is booked.')).toBeTruthy();
  });
});
