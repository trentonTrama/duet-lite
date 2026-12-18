// @vitest-environment jsdom
import type { Run } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { TaskClaudeBar } from './components/TaskClaudeBar.tsx';
import { task } from './testing.tsx';

afterEach(cleanup);
beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

// Invented, like the spec's examples.
const run = (id: number, over: Partial<Run> = {}): Run => ({
  id,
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
  environment: {
    mcpServers: [
      { name: 'Calendar', status: 'connected' },
      { name: 'claude.ai Slack', status: 'connected' },
      { name: 'Jira', status: 'failed' },
    ],
    mcpToolCount: 42,
    skillCount: 6,
    plugins: [],
    permissionMode: 'auto',
  },
  createdAt: '2026-12-10T14:55:00Z',
  startedAt: '2026-12-10T14:55:01Z',
  finishedAt: '2026-12-10T15:00:00Z',
  ...over,
});

const show = (api: Api, over = {}) => {
  const calls = fakeApi(api);
  renderAt(<TaskClaudeBar task={task(12, over)} />);
  return calls;
};

describe('a TODO’s Claude bar', () => {
  it('says where Claude works, and what the last run loaded', async () => {
    show({ 'GET /api/tasks/12/runs': { body: [run(98)] } });
    expect(await screen.findByText('/work')).toBeTruthy();
    const loaded = await screen.findByLabelText('What the last run loaded');
    expect(loaded.textContent).toContain('Last run: auto mode');
    expect(loaded.textContent).toContain('MCP: Calendar, Slack (1 not connected) · 42 tools');
    expect(loaded.textContent).toContain('6 skills');
    expect(loaded.className).toContain('text-muted');
    expect(screen.getByText('48k tokens')).toBeTruthy();
  });

  it('adds up what every run on it cost, with the tokens and model on hover', async () => {
    show({
      'GET /api/tasks/12/runs': {
        body: [run(98), run(97, { costUsd: null, usage: [], status: 'stopped' }), run(96)],
      },
    });
    const cost = await screen.findByRole('button', { name: 'Claude on this TODO: $0.24' });
    const details = document.getElementById(cost.getAttribute('aria-describedby') ?? '');
    expect(details?.textContent).toContain('Claude on this TODO, across 2 runs');
    expect(details?.textContent).toContain('Sonnet 5.5 · 2.4k in · 4.8k out');
  });

  it('warns when no tool server connected', async () => {
    const { environment: all } = run(1);
    if (!all) throw new Error('The sample run has an environment');
    const environment = { ...all, mcpServers: [] };
    show({ 'GET /api/tasks/12/runs': { body: [run(98, { environment })] } });
    const loaded = await screen.findByLabelText('What the last run loaded');
    expect(loaded.textContent).toContain('MCP: none connected');
    expect(loaded.className).toContain('text-danger-600');
  });

  it('shows what a run is doing, and stops it', async () => {
    const running = run(99, { status: 'running', activity: 'Reading the venues sheet' });
    const calls = show(
      {
        'GET /api/tasks/12/runs': { body: [run(100, { status: 'queued' }), running] },
        'GET /api/runs/99': { body: running },
        'PATCH /api/runs/99': { body: { ...running, status: 'stopped' } },
      },
      { activeRunId: 99 },
    );
    expect(await screen.findByText('Reading the venues sheet · 1 queued')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => {
      expect(calls).toContainEqual({ key: 'PATCH /api/runs/99', body: { status: 'stopped' } });
    });
    expect(await screen.findByText('Stopping Claude…')).toBeTruthy();
    // The stopped run's answer is kept, so Stop can't be pressed again.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stop' }).hasAttribute('disabled')).toBe(true);
    });
  });

  it('compacts the session, and asks before a fresh start', async () => {
    const calls = show({
      'GET /api/tasks/12/runs': { body: [run(98)] },
      'POST /api/tasks/12/runs': { status: 201, body: run(101, { status: 'queued' }) },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Compact' }));
    await waitFor(() => {
      expect(calls).toContainEqual({ key: 'POST /api/tasks/12/runs', body: { kind: 'compact' } });
    });
    expect(await screen.findByText('Compacting…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fresh start' }));
    const dialog = await screen.findByRole('dialog', { name: /fresh Claude session/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls.filter((c) => c.key === 'POST /api/tasks/12/runs')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fresh start' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fresh start' }));
    await waitFor(() => {
      expect(calls).toContainEqual({ key: 'POST /api/tasks/12/runs', body: { kind: 'fresh' } });
    });
    expect(await screen.findByText('Writing handoff…')).toBeTruthy();
  });

  it('offers neither without a session, nor while Claude works', async () => {
    show({ 'GET /api/tasks/12/runs': { body: [run(98, { sessionId: null })] } });
    await screen.findByLabelText('What the last run loaded');
    expect(screen.queryByRole('button', { name: 'Compact' })).toBeNull();
    cleanup();
    const running = run(99, { status: 'running' });
    show(
      { 'GET /api/tasks/12/runs': { body: [running] }, 'GET /api/runs/99': { body: running } },
      { activeRunId: 99 },
    );
    await screen.findByRole('button', { name: 'Stop' });
    expect(screen.queryByRole('button', { name: 'Fresh start' })).toBeNull();
  });

  it('says when the runs couldn’t load, and tries again', async () => {
    const calls = show({ 'GET /api/tasks/12/runs': { status: 500 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(calls.filter((c) => c.key === 'GET /api/tasks/12/runs')).toHaveLength(2);
    });
  });

  it('turns Claude off, and says messages are just notes then', async () => {
    const calls = show({
      'GET /api/tasks/12/runs': { body: [] },
      'PATCH /api/tasks/12': { body: task(12, { isClaudeEnabled: false }) },
    });
    fireEvent.click(await screen.findByRole('switch', { name: 'Claude' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/tasks/12',
        body: { isClaudeEnabled: false },
      });
    });
    cleanup();
    show({ 'GET /api/tasks/12/runs': { body: [] } }, { isClaudeEnabled: false });
    expect(await screen.findByText('Claude is off. Messages are just notes.')).toBeTruthy();
    expect(screen.queryByLabelText('What the last run loaded')).toBeNull();
  });
});
