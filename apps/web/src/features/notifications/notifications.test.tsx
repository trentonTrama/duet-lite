// @vitest-environment jsdom
import type { Run } from '@duet-lite/contract/types';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { announceRun } from '../../lib/live/runs.ts';
import { findNotifier } from '../../platform/index.ts';
import { NotifyButton, useRunNotifications } from './index.ts';

// The browser's notifications, recording what's shown.
class FakeNotification {
  static permission: NotificationPermission = 'granted';
  static answer: NotificationPermission = 'granted';
  static shown: FakeNotification[] = [];
  static requestPermission = vi.fn(() => Promise.resolve(FakeNotification.answer));
  onclick: (() => void) | null = null;
  close = vi.fn();
  readonly title: string;
  readonly options: { body: string; tag: string };
  constructor(title: string, options: { body: string; tag: string }) {
    this.title = title;
    this.options = options;
    FakeNotification.shown.push(this);
  }
}
const global = window as unknown as Record<string, unknown>;

const run = (fields: Partial<Run> = {}) =>
  ({
    id: 40,
    kind: 'reply',
    status: 'done',
    error: null,
    taskId: 12,
    meetingId: null,
    conversationId: 5,
    scheduleId: null,
    ...fields,
  }) as Run;

function Listening() {
  useRunNotifications();
  return <p>Listening</p>;
}
async function listenAt(path: string) {
  const shown = renderAt(<Listening />, path);
  await screen.findByText('Listening');
  return shown;
}

beforeEach(() => {
  global['Notification'] = FakeNotification;
  FakeNotification.permission = 'granted';
  FakeNotification.answer = 'granted';
  FakeNotification.shown = [];
  localStorage.setItem('duet.notify', 'all');
  fakeApi({
    'GET /api/tasks/12': { body: { id: 12, title: 'Plan the offsite' } },
    'GET /api/schedules/3': { body: { id: 3, title: 'Monday inbox sweep' } },
    'GET /api/conversations/5': { body: { id: 5, title: 'Venue' } },
    'GET /api/meetings/7': { body: { id: 7, title: 'Weekly sync' } },
    'GET /api/conversations/5/messages': {
      body: [{ id: 1, runId: 40, body: '**Lake house** fits [20](https://example.com/lake)' }],
    },
  });
});
afterEach(() => {
  cleanup();
  delete global['Notification'];
  delete global['duetDesktop'];
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('a browser notification when Claude finishes', () => {
  it('says Claude replied on which TODO, and opens the answer when clicked', async () => {
    const { router } = await listenAt('/c');
    act(() => {
      announceRun(run({ status: 'running' }));
      announceRun(run());
      announceRun(run());
    });
    await waitFor(() => {
      expect(FakeNotification.shown).toHaveLength(1);
    });
    const [note] = FakeNotification.shown;
    expect(note?.title).toBe('Claude replied · #12 Plan the offsite');
    expect(note?.options.body).toBe('Lake house fits 20');
    act(() => {
      note?.onclick?.();
    });
    expect(router.state.location.pathname).toBe('/t/12/c/5');
  });

  it('says a scheduled run failed by the schedule’s name, even when only those are wanted', async () => {
    localStorage.setItem('duet.notify', 'scheduled');
    await listenAt('/c');
    act(() => {
      announceRun(run());
      announceRun(run({ id: 41, scheduleId: 3, status: 'failed', error: 'Out of credit' }));
    });
    await waitFor(() => {
      expect(FakeNotification.shown).toHaveLength(1);
    });
    expect(FakeNotification.shown[0]?.title).toBe('Scheduled run failed: Monday inbox sweep');
  });

  it('on a meeting, says which', async () => {
    const { router } = await listenAt('/');
    act(() => {
      announceRun(run({ id: 42, kind: 'prep', taskId: null, meetingId: 7, conversationId: null }));
    });
    await waitFor(() => {
      expect(FakeNotification.shown).toHaveLength(1);
    });
    expect(FakeNotification.shown[0]?.title).toBe('Claude replied · Weekly sync');
    act(() => {
      FakeNotification.shown[0]?.onclick?.();
    });
    expect(router.state.location.pathname).toBe('/c/7');
  });

  it('keeps quiet while you read that TODO, or when they’re off', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await listenAt('/t/12');
    act(() => {
      announceRun(run());
    });
    localStorage.setItem('duet.notify', 'off');
    act(() => {
      announceRun(run({ id: 41, taskId: 13 }));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(FakeNotification.shown).toHaveLength(0);
  });

  it('isn’t the page’s to show in the desktop app, which shows its own', () => {
    global['duetDesktop'] = { dictate: vi.fn() };
    expect(findNotifier()).toBeNull();
  });
});

describe('the notifications button', () => {
  it('goes from off to all replies, asking the browser first, and stays off if refused', async () => {
    localStorage.clear();
    FakeNotification.permission = 'default';
    FakeNotification.answer = 'denied';
    renderAt(<NotifyButton />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notify: off' }));
    expect(FakeNotification.requestPermission).toHaveBeenCalled();
    // Said in a toast, as today.
    expect(await screen.findByText('Notify: off')).toBeTruthy();
    FakeNotification.answer = 'granted';
    fireEvent.click(screen.getByRole('button', { name: 'Notify: off' }));
    await screen.findByRole('button', { name: 'Notify: all replies' });
    expect(localStorage.getItem('duet.notify')).toBe('all');
  });
});
