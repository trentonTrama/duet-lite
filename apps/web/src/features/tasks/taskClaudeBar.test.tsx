// @vitest-environment jsdom
import type { Run } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { TaskClaudeBar } from './components/TaskClaudeBar.tsx';
import { task } from './testing.tsx';

afterEach(cleanup);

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
