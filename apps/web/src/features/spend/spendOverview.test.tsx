// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { SpendOverview } from './components/SpendOverview.tsx';

afterEach(cleanup);

// Invented, like the spec's example.
const spend = {
  since: null,
  costUsd: 4.86,
  callCount: 57,
  resumes: { count: 23, coldCount: 9, tokens: 1_840_000, costUsd: 1.31 },
  byArea: [
    { area: 'meetings', costUsd: 2.1, callCount: 12 },
    { area: 'naming', costUsd: 0.02, callCount: 6 },
  ],
  byModel: [
    {
      model: 'claude-sonnet-5-5',
      inputTokens: 52_000,
      outputTokens: 210_000,
      cacheReadTokens: 4_100_000,
      cacheWriteTokens: 620_000,
      costUsd: 4.7,
    },
  ],
  byDay: [{ day: '2026-12-10', costUsd: 2.54 }],
};

describe('the spend overview', () => {
  it('says the total, what picking up sessions cost, and where it went', async () => {
    const calls = fakeApi({ 'GET /api/spend': { body: spend } });
    renderAt(<SpendOverview />);
    // The last 30 days to start with.
    await waitFor(() => {
      expect(calls[0]?.key).toMatch(/^GET \/api\/spend\?since=/);
    });
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'all' } });
    expect(await screen.findByText('$4.86')).toBeTruthy();
    expect(
      screen.getByText(
        'Picking up earlier sessions: 23 times (9 after the cache had expired), re-reading 1.8M tokens for $1.31.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('table', { name: 'By area' }).textContent).toContain(
      'Naming TODOs and conversations6$0.02',
    );
    expect(screen.getByRole('table', { name: 'By model' }).textContent).toContain(
      'Sonnet 5.552k in · 210k out · 4.1M cache read · 620k cache write$4.70',
    );
    expect(screen.getByRole('table', { name: 'By day' }).textContent).toContain('$2.54');
  });

  it('says when nothing called the AI', async () => {
    fakeApi({
      'GET /api/spend': { body: { ...spend, callCount: 0, byArea: [], byModel: [], byDay: [] } },
    });
    renderAt(<SpendOverview />);
    fireEvent.change(await screen.findByLabelText('Period'), { target: { value: 'all' } });
    expect(await screen.findByText('Nothing called the AI.')).toBeTruthy();
  });
});
