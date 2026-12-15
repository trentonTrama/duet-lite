// @vitest-environment jsdom
import { listConversationMessagesQueryKey } from '@duet-lite/contract/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConversationPage } from './components/ConversationPage.tsx';
import { agent, conversation, message } from './fixtures.ts';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';

afterEach(cleanup);

const agents = [agent(), agent({ id: 2, handle: 'researcher', name: 'Researcher' })];
const thread = [
  message({ body: 'What has worked for others?' }),
  message({
    id: 102,
    author: 'agent',
    agentId: 2,
    runId: 104,
    title: 'Workshops win',
    body: 'Morning **workshops** drew the most people.',
  }),
  message({ id: 103, kind: 'note', body: 'Keep it under 50 people.' }),
  message({ id: 104, author: 'system', kind: 'status', body: 'Claude was stopped' }),
  message({ id: 107, author: 'system', kind: 'note', body: 'Moved from TODO #12.' }),
  message({ id: 105, author: 'system', kind: 'error', body: 'Claude couldn’t start.' }),
  message({ id: 106, author: 'agent', agentId: 1, kind: 'wrap-up', body: 'All done.' }),
];

const api = (over: Api = {}): Api => ({
  'GET /api/conversations/5': { body: conversation() },
  'GET /api/conversations/5/tasks': { body: [] },
  'GET /api/conversations/5/messages': { body: thread },
  'GET /api/agents': { body: agents },
  ...over,
});
const open = () =>
  renderAt(<ConversationPage />, '/conversations/5', '/conversations/$conversationId');

describe('a conversation’s page', () => {
  it('shows its title, who’s in it, and every kind of message', async () => {
    fakeApi(api());
    open();
    expect(await screen.findByRole('heading', { name: 'Ideas for a spring event' })).toBeTruthy();
    expect(await screen.findByText('You · @claude · @researcher')).toBeTruthy();
    const list = await screen.findByRole('list', { name: 'Messages' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(7);
    // Replies have titles: the agent's own, or else how it starts. The opening post has the thread's.
    const titles = within(list).getAllByRole('heading', { level: 2 });
    expect(titles.map((title) => title.textContent)).toEqual([
      'Workshops win',
      'Keep it under 50 people.',
      'Moved from TODO #12.',
      'All done.',
    ]);
    // duet-lite's own note isn't shown as yours.
    expect(within(list).getByText('duet-lite')).toBeTruthy();
    // An agent's message has its name and handle, and its Markdown is shown.
    expect(within(list).getByText('@researcher')).toBeTruthy();
    expect(within(list).getByText('workshops').tagName).toBe('STRONG');
    expect(within(list).getAllByText('Note')).toHaveLength(2);
    expect(within(list).getByText('Wrap-up')).toBeTruthy();
    expect(within(list).getByText('Claude was stopped')).toBeTruthy();
    expect(within(list).getByText('Claude couldn’t start.').textContent).toBe(
      'Error: Claude couldn’t start.',
    );
  });

  it('marks it read once it’s open', async () => {
    const calls = fakeApi(
      api({
        'GET /api/conversations/5': { body: conversation({ isUnread: true }) },
        'PATCH /api/conversations/5': { body: conversation() },
      }),
    );
    open();
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/conversations/5',
        body: { isUnread: false },
      });
    });
  });

  it('says when it has no messages yet', async () => {
    fakeApi(api({ 'GET /api/conversations/5/messages': { body: [] } }));
    open();
    expect(await screen.findByText('No messages yet. Write the first one below.')).toBeTruthy();
  });

  it('says when its messages can’t be loaded', async () => {
    fakeApi(api({ 'GET /api/conversations/5/messages': { status: 500 } }));
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load the messages.');
  });

  it('says when it isn’t there', async () => {
    fakeApi(
      api({
        'GET /api/conversations/5': {
          status: 404,
          body: { error: { code: 'not_found', message: 'That no longer exists.', details: {} } },
        },
      }),
    );
    open();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This conversation isn’t here any more.',
    );
  });

  it('says an address that isn’t a conversation isn’t there, without asking', async () => {
    const calls = fakeApi(api());
    renderAt(<ConversationPage />, '/conversations/abc', '/conversations/$conversationId');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This conversation isn’t here any more.',
    );
    expect(calls.some(({ key }) => key.startsWith('GET /api/conversations/'))).toBe(false);
  });

  it('shows the agent that’s answering, and stops it', async () => {
    const calls = fakeApi(
      api({
        'GET /api/conversations/5': { body: conversation({ activeRunId: 30 }) },
        'GET /api/runs/30': {
          body: { id: 30, agentId: 2, status: 'running', activity: 'Searching the web…' },
        },
        'PATCH /api/runs/30': { body: { id: 30, status: 'stopped' } },
      }),
    );
    open();
    const bar = await screen.findByRole('status');
    expect(bar.textContent).toContain('Researcher: Searching the web…');
    expect(within(bar).getByText('Running')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Stop' }));
    await waitFor(() => {
      expect(calls).toContainEqual({ key: 'PATCH /api/runs/30', body: { status: 'stopped' } });
    });
  });
});

describe('the box to write in', () => {
  const box = () => screen.findByRole('textbox', { name: 'Message' });

  it('sends with Enter, and empties once it’s saved', async () => {
    const calls = fakeApi(
      api({ 'POST /api/conversations/5/messages': { status: 201, body: message() } }),
    );
    open();
    const input = await box();
    fireEvent.change(input, { target: { value: '@researcher, how much?' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(calls.some(({ key }) => key.startsWith('POST'))).toBe(false);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'POST /api/conversations/5/messages',
        body: { body: '@researcher, how much?' },
      });
    });
    await waitFor(() => {
      expect((input as HTMLTextAreaElement).value).toBe('');
    });
  });

  it('keeps what was typed while it was sending', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const saved = new Promise((resolve) => {
      answer = resolve;
    });
    fakeApi(
      api({
        'POST /api/conversations/5/messages': { status: 201, body: message() },
      }),
    );
    const { client } = await import('@duet-lite/contract/client');
    const fetch = client.getConfig().fetch as (request: Request) => Promise<Response>;
    client.setConfig({
      fetch: async (request: Request) => {
        if (request.method === 'POST') await saved;
        return fetch(request);
      },
    } as never);
    open();
    const input = await box();
    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'First and the next one' } });
    answer(undefined);
    await waitFor(() => {
      expect((input as HTMLTextAreaElement).value).toBe('and the next one');
    });
  });

  it('keeps what was typed when sending fails', async () => {
    fakeApi(api({ 'POST /api/conversations/5/messages': { status: 500 } }));
    open();
    const input = await box();
    fireEvent.change(input, { target: { value: 'Still here' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Couldn’t send it. Your message is still there.')).toBeTruthy();
    expect((input as HTMLTextAreaElement).value).toBe('Still here');
  });

  it('won’t send nothing', async () => {
    fakeApi(api());
    open();
    fireEvent.change(await box(), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps a half-written message through a live update', async () => {
    fakeApi(api());
    const { queryClient } = open();
    const input = await box();
    fireEvent.change(input, { target: { value: 'Half a tho' } });
    await queryClient.invalidateQueries({
      queryKey: listConversationMessagesQueryKey({ path: { conversationId: 5 } }),
    });
    expect((input as HTMLTextAreaElement).value).toBe('Half a tho');
  });
});
