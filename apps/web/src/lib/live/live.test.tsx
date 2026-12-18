// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import { getHealthQueryKey } from '@duet-lite/contract/react-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDraft } from './useDraft.ts';
import { useLiveUpdates } from './useLiveUpdates.ts';

// jsdom has no EventSource: this one is driven by the test.
class FakeSource extends EventTarget {
  static CLOSED = 2;
  static all: FakeSource[] = [];
  readyState = 0;
  readonly url: string;
  constructor(url: string) {
    super();
    this.url = url;
    FakeSource.all.push(this);
  }
  close() {
    this.readyState = FakeSource.CLOSED;
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  send(event: { type: string; [field: string]: unknown }) {
    this.dispatchEvent(new MessageEvent(event.type, { data: JSON.stringify(event) }));
  }
  drop(forGood = false) {
    this.readyState = forGood ? FakeSource.CLOSED : 0;
    this.dispatchEvent(new Event('error'));
  }
}
const latest = () => FakeSource.all.at(-1) as FakeSource;

// As the generated query keys are made, so the app's own `getHealthQueryKey()` matches.
const key = (_id: string, path?: Record<string, number>) => [
  { _id, baseUrl: api.getConfig().baseUrl, path },
];
const changed = { type: 'changed', change: 'updated', meetingId: null, conversationId: null };
const run = {
  id: 30,
  agentId: 1,
  taskId: 12,
  meetingId: null,
  conversationId: null,
  scheduleId: null,
  promptId: null,
  kind: 'plan',
  status: 'running',
  createdAt: '2026-12-11T09:30:00Z',
};

let client: QueryClient;
let stale: (id: string, path?: Record<string, number>) => boolean | undefined;

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeSource);
  vi.useFakeTimers();
  FakeSource.all = [];
  client = new QueryClient();
  for (const [id, path] of [
    ['getTask', { taskId: 12 }],
    ['getTask', { taskId: 13 }],
    ['listTasks'],
    ['getHealth'],
  ] as const)
    client.setQueryData(key(id, path), {});
  stale = (id, path) => client.getQueryState(key(id, path))?.isInvalidated;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  renderHook(useLiveUpdates, { wrapper });
  latest().open();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useLiveUpdates', () => {
  it('follows the event stream on the app’s own address', () => {
    expect(latest().url).toBe('/api/events');
  });

  it('reads again only what holds the change', () => {
    latest().send({ ...changed, resource: 'task', id: 12, taskId: null });
    expect(stale('getTask', { taskId: 12 })).toBe(true);
    expect(stale('listTasks')).toBe(true);
    expect(stale('getTask', { taskId: 13 })).toBe(false);
    expect(stale('getHealth')).toBe(false);
  });

  it('reads again a run’s TODO when the run starts or ends, not as it works', () => {
    client.setQueryData(key('listTaskRuns', { taskId: 12 }), {});
    latest().send({ type: 'run', run });
    expect(stale('getTask', { taskId: 12 })).toBe(true);
    expect(stale('listTaskRuns', { taskId: 12 })).toBe(true);
    client.setQueryData(key('getTask', { taskId: 12 }), {});
    client.setQueryData(key('listTaskRuns', { taskId: 12 }), {});
    latest().send({ type: 'run', run: { ...run, activity: 'Writing…' } });
    expect(stale('getTask', { taskId: 12 })).toBe(false);
    expect(stale('listTaskRuns', { taskId: 12 })).toBe(true);
    latest().send({ type: 'run', run: { ...run, status: 'done' } });
    expect(stale('getTask', { taskId: 12 })).toBe(true);
  });

  it('leaves a read that failed with no answer to its Try again, but not one that has an answer', () => {
    const failed = (id: string, data?: object) => {
      const query = client.getQueryCache().build(client, { queryKey: key(id) });
      query.setState({ status: 'error', error: new Error('Down.'), data });
    };
    failed('listMeetings');
    failed('listProjects', {});
    latest().send({ type: 'run', run });
    expect(stale('listMeetings')).toBe(false);
    expect(stale('listProjects')).toBe(true);
  });

  it('reads everything again when an event can’t be read', () => {
    latest().dispatchEvent(new MessageEvent('changed', { data: '{nope' }));
    expect(stale('getTask', { taskId: 13 })).toBe(true);
  });

  it('checks the server at once when the stream drops, and reads all again once back', () => {
    latest().drop();
    expect(stale('getHealth')).toBe(true);
    expect(stale('getTask', { taskId: 13 })).toBe(false);
    client.setQueryData(getHealthQueryKey(), {});
    latest().drop();
    expect(stale('getHealth')).toBe(true);
    latest().open();
    expect(stale('getTask', { taskId: 13 })).toBe(true);
  });

  it('tries again, waiting longer each time, when the stream is closed for good', () => {
    latest().drop(true);
    expect(FakeSource.all).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeSource.all).toHaveLength(2);
    latest().drop(true);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeSource.all).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeSource.all).toHaveLength(3);
  });

  it('tries again at once when the server answers again', () => {
    latest().drop(true);
    client.setQueryData(getHealthQueryKey(), { ok: true });
    expect(FakeSource.all).toHaveLength(2);
    // And not again when the wait is over.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeSource.all).toHaveLength(2);
  });

  it('stops when the app does', () => {
    cleanup();
    expect(latest().readyState).toBe(FakeSource.CLOSED);
  });
});

describe('useDraft', () => {
  const draft = (saved: string) =>
    renderHook(({ saved }) => useDraft(saved), { initialProps: { saved } });

  it('follows the saved copy until the user types', () => {
    const { result, rerender } = draft('Plan the offsite');
    rerender({ saved: 'Plan the offsite in May' });
    expect(result.current.draft).toBe('Plan the offsite in May');
    expect(result.current.edited).toBe(false);
  });

  it('keeps what the user typed when the saved copy changes, and says so', () => {
    const { result, rerender } = draft('Plan the offsite');
    act(() => {
      result.current.setDraft('Plan the offsite for the team');
    });
    rerender({ saved: 'Plan the offsite in May' });
    expect(result.current.draft).toBe('Plan the offsite for the team');
    expect(result.current.changedElsewhere).toBe(true);
    act(() => {
      result.current.discard();
    });
    expect(result.current.draft).toBe('Plan the offsite in May');
    expect(result.current.edited).toBe(false);
  });

  it('is one with the saved copy again once that catches up', () => {
    const { result, rerender } = draft('Plan the offsite');
    act(() => {
      result.current.setDraft('Plan the offsite for the team');
    });
    rerender({ saved: 'Plan the offsite for the team' });
    expect(result.current.edited).toBe(false);
    rerender({ saved: 'Plan the offsite, done' });
    expect(result.current.draft).toBe('Plan the offsite, done');
  });
});
