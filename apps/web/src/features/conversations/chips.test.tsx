// @vitest-environment jsdom
import type { Document, Run } from '@duet-lite/contract/types';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { ConversationPage } from './components/ConversationPage.tsx';
import { agent, conversation, message } from './fixtures.ts';

afterEach(cleanup);

// Invented, like the spec's examples.
const run = (over: Partial<Run> = {}): Run => ({
  id: 104,
  agentId: 1,
  taskId: null,
  meetingId: null,
  conversationId: 5,
  scheduleId: null,
  promptId: null,
  approvalId: null,
  kind: 'reply',
  status: 'done',
  trigger: 'user',
  instructions: null,
  activity: null,
  sessionId: 'sess-5',
  contextTokens: 1200,
  costUsd: 0.02,
  usage: [
    {
      model: 'claude-sonnet-5-5',
      inputTokens: 1200,
      outputTokens: 2400,
      cacheReadTokens: 38000,
      cacheWriteTokens: 9000,
      costUsd: 0.02,
    },
  ],
  resume: null,
  error: null,
  changedDocumentIds: [],
  environment: null,
  createdAt: '2026-12-11T09:01:00Z',
  startedAt: '2026-12-11T09:01:00Z',
  finishedAt: '2026-12-11T09:03:00Z',
  ...over,
});

const document = (over: Partial<Document> = {}): Document => ({
  id: 7,
  taskId: null,
  meetingId: null,
  conversationId: 5,
  kind: 'artifact',
  name: 'report.md',
  mediaType: 'text/markdown',
  size: 120,
  isText: true,
  createdAt: '2026-12-11T09:02:00Z',
  updatedAt: '2026-12-11T09:02:00Z',
  ...over,
});

const thread = [
  message({ body: 'Compare three venues for the spring event.' }),
  message({ id: 102, author: 'agent', agentId: 1, runId: 104, body: 'Looking at venues now.' }),
  message({ id: 103, author: 'agent', agentId: 1, runId: 104, body: 'Done: see the report.' }),
];

function open(over: Api = {}) {
  const calls = fakeApi({
    'GET /api/conversations/5': { body: conversation() },
    'GET /api/conversations/5/tasks': { body: [] },
    'GET /api/conversations/5/messages': { body: thread },
    'GET /api/conversations/5/approvals': { body: [] },
    'GET /api/agents': { body: [agent()] },
    ...over,
  });
  renderAt(<ConversationPage />, '/conversations/5', '/conversations/$conversationId');
  return calls;
}
const replyTo = async (text: string) =>
  (await screen.findByText(text)).closest('li') as HTMLElement;

describe('the documents a reply’s run wrote', () => {
  it('show under its last reply, new or updated, and open the file', async () => {
    open({
      'GET /api/conversations/5/runs': { body: [run({ changedDocumentIds: [7, 8, 9] })] },
      'GET /api/conversations/5/documents': {
        body: [
          document(),
          // Made before the run started: it changed it.
          document({ id: 8, name: 'notes/venues.md', createdAt: '2026-12-10T10:00:00Z' }),
          // 9 was deleted since: not shown.
        ],
      },
    });
    const last = await replyTo('Done: see the report.');
    const chips = await within(last).findByRole('list', { name: 'Documents written' });
    const links = within(chips).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'report.md· new',
      'notes/venues.md· updated',
    ]);
    // A conversation's document has no page yet: the file opens in a new tab.
    expect(links[0]?.getAttribute('href')).toBe('/api/documents/7/content');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    // Only once per run, under the last thing it wrote.
    const first = await replyTo('Looking at venues now.');
    expect(within(first).queryByRole('list', { name: 'Documents written' })).toBeNull();
  });

  it('open a TODO’s document at its address', async () => {
    open({
      'GET /api/conversations/5': { body: conversation({ taskId: 12 }) },
      'GET /api/conversations/5/runs': {
        body: [run({ taskId: 12, changedDocumentIds: [7] })],
      },
      'GET /api/tasks/12/documents': {
        body: [document({ taskId: 12, conversationId: null, name: 'drafts/venue plan.md' })],
      },
    });
    const link = await screen.findByRole('link', { name: /drafts\/venue plan\.md/ });
    expect(link.getAttribute('href')).toBe('#/t/12/a/drafts/venue%20plan.md');
    expect(link.getAttribute('target')).toBeNull();
  });

  it('open a meeting’s document in its Artifacts tab', async () => {
    open({
      'GET /api/conversations/5': { body: conversation({ meetingId: 3 }) },
      'GET /api/conversations/5/runs': {
        body: [run({ meetingId: 3, changedDocumentIds: [7] })],
      },
      'GET /api/meetings/3/documents': {
        body: [document({ meetingId: 3, conversationId: null, name: 'venue plan.md' })],
      },
    });
    const link = await screen.findByRole('link', { name: /venue plan\.md/ });
    expect(link.getAttribute('href')).toBe('#/c/3?tab=artifacts&a=venue%20plan.md');
    expect(link.getAttribute('target')).toBeNull();
  });

  it('read no documents when no run wrote any', async () => {
    const calls = open({ 'GET /api/conversations/5/runs': { body: [run()] } });
    await replyTo('Done: see the report.');
    await waitFor(() => {
      expect(calls.map((call) => call.key)).toContain('GET /api/conversations/5/runs');
    });
    expect(calls.map((call) => call.key)).not.toContain('GET /api/conversations/5/documents');
    expect(screen.queryByRole('list', { name: 'Documents written' })).toBeNull();
  });
});

describe('what a reply’s run cost', () => {
  it('shows by its last reply, with the tokens and model on hover', async () => {
    open({
      'GET /api/conversations/5/runs': {
        body: [
          run({
            resume: {
              tokens: 46000,
              cacheReadTokens: 0,
              cacheWriteTokens: 46000,
              isCold: true,
              costUsd: 0.01,
            },
          }),
        ],
      },
    });
    const last = await replyTo('Done: see the report.');
    const cost = await within(last).findByRole('button', { name: '$0.02' });
    const details = window.document.getElementById(cost.getAttribute('aria-describedby') ?? '');
    expect(details?.textContent).toContain(
      'Sonnet 5.5 · 1.2k in · 2.4k out · 38k cache read · 9k cache write',
    );
    expect(details?.textContent).toContain(
      'Picked up the session: re-read 46k tokens, $0.01 (cache had expired)',
    );
    const first = await replyTo('Looking at venues now.');
    expect(within(first).queryByRole('button', { name: '$0.02' })).toBeNull();
  });
});
