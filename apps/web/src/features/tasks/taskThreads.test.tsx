// @vitest-environment jsdom
import type { Conversation, Message } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { TaskThreads } from './components/TaskThreads.tsx';
import { task } from './testing.tsx';

afterEach(cleanup);

// Invented, like the spec's examples.
const thread = (id: number, over: Partial<Conversation> = {}): Conversation => ({
  id,
  projectId: null,
  taskId: 12,
  meetingId: null,
  title: `Thread ${String(id)}`,
  agentIds: [1],
  tags: [],
  isUnread: false,
  isArchived: false,
  blurb: `How thread ${String(id)} opens.`,
  snippet: `The latest in thread ${String(id)}.`,
  replyCount: 0,
  activeRunId: null,
  createdAt: `2026-12-1${String(id)}T09:00:00Z`,
  updatedAt: `2026-12-1${String(id)}T09:00:00Z`,
  lastMessageAt: `2026-12-1${String(id)}T09:00:00Z`,
  ...over,
});
const message = (id: number, conversationId: number, body: string): Message => ({
  id,
  conversationId,
  author: 'agent',
  agentId: 1,
  runId: 90,
  kind: 'message',
  title: null,
  body,
  createdAt: '2026-12-11T09:00:00Z',
});
const claude = { id: 1, handle: 'claude', name: 'Claude', isEnabled: true };

// The API lists the latest first.
const threads = [
  thread(3, { title: 'Venues', isUnread: true }),
  thread(2, {
    title: null,
    blurb:
      'Check this with the driver. He knows the road, and which days the bridge is closed for repairs.',
    replyCount: 4,
  }),
  thread(1, { title: 'Dates', isArchived: true }),
];
const api = (over: Api = {}): Api => ({
  'GET /api/tasks/12/conversations': { body: threads },
  'GET /api/agents': { body: [claude] },
  'GET /api/conversations/2': { body: threads[1] },
  'GET /api/conversations/2/messages': { body: [message(201, 2, 'A bus leaves at 8:00.')] },
  'GET /api/conversations/3': { body: threads[0] },
  'GET /api/conversations/3/messages': { body: [message(301, 3, 'Two venues are free.')] },
  'PATCH /api/conversations/3': { body: { ...threads[0], isUnread: false } },
  ...over,
});
const show = (path = '/t/12', over = {}) =>
  renderAt(
    <TaskThreads task={task(12, over)} />,
    path,
    path.includes('/c/') ? '/t/$taskId/c/$conversationId' : '/t/$taskId',
  );
const cards = async () => [...(await screen.findByRole('list', { name: 'Threads' })).children];
const opened = () => within(screen.getByRole('list', { name: 'Threads' })).queryAllByRole('region');

describe('a TODO’s thread', () => {
  it('lists its conversations oldest first, and opens the newest when it has news', async () => {
    const calls = fakeApi(api());
    show();
    const [older, newest] = await cards();
    // The archived one stays out.
    expect(await cards()).toHaveLength(2);
    expect(within(older as HTMLElement).getByRole('button', { name: /Check this/ })).toBeTruthy();
    // Untitled, so how it opens names it. Its reply count shows without opening it.
    expect(within(older as HTMLElement).getByText('Check this with the driver.')).toBeTruthy();
    expect(
      within(older as HTMLElement).getByText(
        'He knows the road, and which days the bridge is closed for repairs.',
      ),
    ).toBeTruthy();
    expect(within(older as HTMLElement).getByText('4 replies')).toBeTruthy();
    expect(within(newest as HTMLElement).getByRole('region', { name: 'Venues' })).toBeTruthy();
    expect(within(newest as HTMLElement).getByText('New')).toBeTruthy();
    expect(await within(newest as HTMLElement).findByText('Two venues are free.')).toBeTruthy();
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/conversations/3',
        body: { isUnread: false },
      });
    });
    expect(screen.getByText('2 threads · click one to open it and reply')).toBeTruthy();
  });

  it('opens one to reply in it, and Esc or Collapse folds it', async () => {
    const calls = fakeApi(
      api({
        'GET /api/tasks/12/conversations': { body: [threads[1]] },
        'POST /api/conversations/2/messages': { status: 201, body: message(202, 2, 'Fine') },
      }),
    );
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Check this/ }));
    expect(await screen.findByText('A bus leaves at 8:00.')).toBeTruthy();
    const box = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(box, { target: { value: 'Is 8:00 too early?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'POST /api/conversations/2/messages',
        body: { body: 'Is 8:00 too early?' },
      });
    });
    // What's typed when it folds is still there when it opens again.
    await waitFor(() => {
      expect((box as HTMLTextAreaElement).value).toBe('');
    });
    fireEvent.change(box, { target: { value: 'And the way back?' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByText('A bus leaves at 8:00.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Check this/ }));
    expect(
      (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })).value,
    ).toBe('And the way back?');
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /Check this/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Collapse' }));
    expect(opened()).toHaveLength(0);
  });

  it('expands and collapses them all', async () => {
    fakeApi(api());
    show();
    await screen.findByRole('region', { name: 'Venues' });
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(opened()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(opened()).toHaveLength(0);
  });

  it('opens the thread a link points to', async () => {
    fakeApi(api());
    show('/t/12/c/2');
    expect(await screen.findByText('A bus leaves at 8:00.')).toBeTruthy();
  });

  it('shows an archived thread when a link points to it', async () => {
    fakeApi(
      api({
        'GET /api/conversations/1': { body: threads[2] },
        'GET /api/conversations/1/messages': { body: [message(101, 1, 'Friday works.')] },
      }),
    );
    show('/t/12/c/1');
    expect(await screen.findByText('Friday works.')).toBeTruthy();
  });

  it('starts a new thread, or leaves a note Claude won’t answer', async () => {
    const started = thread(4, { title: null });
    const calls = fakeApi(
      api({
        'GET /api/tasks/12/conversations': { body: [] },
        'POST /api/tasks/12/conversations': { status: 201, body: started },
        'GET /api/conversations/4': { body: started },
        'GET /api/conversations/4/messages': { body: [] },
      }),
    );
    show();
    expect(await screen.findByText('No messages yet. Start a thread.')).toBeTruthy();
    const box = screen.getByPlaceholderText('Start a new thread with Claude…');
    fireEvent.change(box, { target: { value: 'Can we keep it under an hour?' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'POST /api/tasks/12/conversations',
        body: { body: 'Can we keep it under an hour?' },
      });
    });
    await waitFor(() => {
      expect((box as HTMLTextAreaElement).value).toBe('');
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ask Claude' }));
    fireEvent.change(box, { target: { value: 'The budget is 5k.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'POST /api/tasks/12/conversations',
        body: { body: 'The budget is 5k.', kind: 'note' },
      });
    });
  });

  it('only takes notes when Claude is off for the TODO', async () => {
    fakeApi(api({ 'GET /api/tasks/12/conversations': { body: [] } }));
    show('/t/12', { isClaudeEnabled: false });
    await screen.findByText('No messages yet. Start a thread.');
    expect(screen.queryByRole('checkbox', { name: 'Ask Claude' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add note' })).toBeTruthy();
  });

  it('says when the thread couldn’t load, and tries again', async () => {
    const calls = fakeApi(api({ 'GET /api/tasks/12/conversations': { status: 500 } }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(calls.filter((c) => c.key === 'GET /api/tasks/12/conversations')).toHaveLength(2);
    });
  });
});
