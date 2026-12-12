// @vitest-environment jsdom
import type { Approval } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, renderWithApi, said } from '../testApi.tsx';
import { Approvals } from './Approvals.tsx';
import type { ApprovalOwner } from './useApprovals.ts';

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

const approval = (fields: Partial<Approval> = {}): Approval => ({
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
  ...fields,
});

function show(list: Approval[], owner: ApprovalOwner = { taskId: 18 }, patch = 200) {
  const api = fakeApi((request) => {
    if (request.method === 'GET') return { body: list };
    if (request.method === 'PATCH')
      return patch === 200
        ? { body: approval({ status: 'approved' }) }
        : {
            status: patch,
            body: { error: { code: 'conflict', message: 'Already decided.', details: null } },
          };
    return undefined;
  });
  renderWithApi(<Approvals owner={owner} />);
  return api;
}
const patches = (api: ReturnType<typeof fakeApi>) =>
  api.calls.filter((call) => call.method === 'PATCH');

describe('approvals', () => {
  it('show the whole call, every field in full, with its status', async () => {
    const text = 'A long message. '.repeat(80);
    show([approval({ input: { channel: '#team-offsite', text, blocks: [{ type: 'section' }] } })]);
    const card = (await screen.findByText('slack · send_message')).closest('div') as HTMLElement;
    const call = within(card.parentElement as HTMLElement).getByLabelText(
      'Exactly what would be sent',
    );
    expect(JSON.parse(call.textContent)).toEqual({
      channel: '#team-offsite',
      text,
      blocks: [{ type: 'section' }],
    });
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByText(/1 action · 0 completed/)).toBeTruthy();
    expect(screen.getByText('1 to approve')).toBeTruthy();
  });

  it('show characters that hide or reorder text as escapes', async () => {
    show([approval({ input: { text: 'pay \u202Eevil\u200B' } })]);
    const call = await screen.findByLabelText('Exactly what would be sent');
    expect(call.textContent).toContain('pay \\u202eevil\\u200b');
    expect(JSON.parse(call.textContent)).toEqual({ text: 'pay \u202Eevil\u200B' });
  });

  it('offer no second yes once one is saved, until the list is fresh', async () => {
    const api = show([approval()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve & send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Approve & send' })).toBeNull();
    });
    expect(patches(api)).toHaveLength(1);
  });

  it('keep Cancel from seeming to stop a call already on its way', async () => {
    fakeApi((request) =>
      request.method === 'GET' ? { body: [approval()] } : new Promise(() => undefined),
    );
    renderWithApi(<Approvals owner={{ taskId: 18 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve & send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }));
    const dialog = screen.getByRole('dialog', { name: 'Send this exactly as shown?' });
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveProperty(
        'disabled',
        true,
      );
    });
  });

  it('approve only on the second yes, with the call shown again', async () => {
    const api = show([approval()]);
    const approve = await screen.findByRole('button', { name: 'Approve & send' });
    // Not the vermilion main action: sending is never the default.
    expect(approve.className).not.toContain('bg-accent');
    fireEvent.click(approve);
    expect(patches(api)).toHaveLength(0);
    const dialog = screen.getByRole('dialog', { name: 'Send this exactly as shown?' });
    expect(within(dialog).getByLabelText('Exactly what would be sent').textContent).toContain(
      'Here are the three venues we liked.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(patches(api)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Approve & send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }));
    await waitFor(() => {
      expect(patches(api)).toHaveLength(1);
    });
    const [sent] = patches(api);
    expect(sent && said(sent)).toBe('PATCH /api/approvals/1');
    expect(await sent?.json()).toEqual({ status: 'approved' });
  });

  it('reject only with a reason, which goes to Claude', async () => {
    const api = show([approval()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog', { name: 'Reject this call?' });
    const reject = within(dialog).getByRole('button', { name: 'Reject' });
    expect(reject).toHaveProperty('disabled', true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Why not/ }), {
      target: { value: '  Wait until Friday  ' },
    });
    fireEvent.click(reject);
    await waitFor(() => {
      expect(patches(api)).toHaveLength(1);
    });
    expect(await patches(api)[0]?.json()).toEqual({
      status: 'rejected',
      note: 'Wait until Friday',
    });
  });

  it('retry a failed call by approving it again, asking twice too', async () => {
    const api = show([approval({ status: 'failed', sentByRunId: 97 })]);
    expect(await screen.findByText(/Not sent: the run didn’t make this exact call/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(patches(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }));
    await waitFor(() => {
      expect(patches(api)).toHaveLength(1);
    });
    expect(await patches(api)[0]?.json()).toEqual({ status: 'approved' });
  });

  it('offer nothing to decide once it’s decided, and show why it was rejected', async () => {
    show([
      approval({ id: 1, status: 'approved' }),
      approval({ id: 2, status: 'sent' }),
      approval({ id: 3, status: 'rejected', note: 'Too early' }),
    ]);
    expect(await screen.findByText('Your reason: Too early')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve|Retry|Reject/ })).toBeNull();
    expect(screen.getByText('Sending')).toBeTruthy();
    expect(screen.getByText(/3 actions · 1 completed/)).toBeTruthy();
  });

  it('say so, and send nothing more, when someone else decided first', async () => {
    const api = show([approval()], { taskId: 18 }, 409);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve & send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }));
    const dialog = screen.getByRole('dialog', { name: 'Send this exactly as shown?' });
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Already decided.');
    expect(patches(api)).toHaveLength(1);
  });

  it('read a meeting’s, a conversation’s or a run’s', async () => {
    for (const [owner, path] of [
      [{ meetingId: 1 }, 'GET /api/meetings/1/approvals'],
      [{ conversationId: 5 }, 'GET /api/conversations/5/approvals'],
      [{ runId: 95 }, 'GET /api/runs/95/approvals'],
    ] as const) {
      const api = show([], owner);
      expect(await screen.findByText(/No approvals yet/)).toBeTruthy();
      expect(api.calls.map(said)).toEqual([path]);
      cleanup();
    }
  });

  it('say when they can’t be loaded', async () => {
    fakeApi(() => ({ status: 500, body: {} }));
    renderWithApi(<Approvals owner={{ taskId: 18 }} />);
    expect(await screen.findByText('Couldn’t load the approvals.')).toBeTruthy();
  });
});
