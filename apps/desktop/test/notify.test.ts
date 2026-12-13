import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Notify } from '../src/settings.ts';
import { notifier, plainSnippet, type Note } from '../src/notify.ts';

const url = 'http://127.0.0.1:4320';
// The backend, as far as notifications read it.
const answers: Record<string, unknown> = {
  '/api/tasks/12': { title: 'Plan the offsite' },
  '/api/schedules/3': { title: 'Monday inbox sweep' },
  '/api/meetings/7': { title: 'Weekly sync' },
  '/api/conversations/5': { title: 'Venue' },
  '/api/conversations/5/messages': [
    { runId: null, body: 'Find a venue for 20 people' },
    { runId: 40, body: '## Venues\n\n- **Lake house**: fits [20](https://example.com/lake)' },
  ],
};
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((address: string) => {
      const answer = answers[new URL(address).pathname];
      return Promise.resolve(Response.json(answer ?? {}, { status: answer ? 200 : 404 }));
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const run = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'run',
    run: {
      id: 40,
      kind: 'reply',
      status: 'done',
      error: null,
      taskId: 12,
      meetingId: null,
      conversationId: 5,
      scheduleId: null,
      ...fields,
    },
  });

function setUp(notify: Notify = 'all', looking = false) {
  const show = vi.fn<(note: Note) => void>();
  const onRun = notifier({ url, notify: () => notify, lookingAt: () => looking, show });
  return { show, onRun };
}

describe('a notification when Claude finishes', () => {
  test('says Claude replied, on which TODO, with the start of the reply, and opens it', async () => {
    const { show, onRun } = setUp();
    onRun(run());
    await vi.waitFor(() => {
      expect(show).toHaveBeenCalledOnce();
    });
    expect(show).toHaveBeenCalledWith({
      title: 'Claude replied · #12',
      subtitle: 'Plan the offsite',
      body: 'Venues Lake house: fits 20',
      place: '#/t/12',
      hash: '#/t/12/c/5',
    });
  });

  test('comes once a run is done or failed, once each, and not for duet-lite’s own runs', async () => {
    const { show, onRun } = setUp();
    onRun(run({ status: 'running' }));
    onRun(run({ kind: 'plan-check' }));
    onRun(run({ status: 'stopped' }));
    onRun('not json');
    onRun(run());
    onRun(run());
    await vi.waitFor(() => {
      expect(show).toHaveBeenCalledOnce();
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(show).toHaveBeenCalledOnce();
  });

  test('says a scheduled run failed, by the schedule’s name', async () => {
    const { show, onRun } = setUp('scheduled');
    onRun(run());
    onRun(run({ id: 41, scheduleId: 3, status: 'failed', error: 'Out of credit' }));
    await vi.waitFor(() => {
      expect(show).toHaveBeenCalledOnce();
    });
    expect(show.mock.calls[0]?.[0]).toMatchObject({
      title: 'Scheduled run failed: Monday inbox sweep',
      subtitle: '#12 Plan the offsite',
      body: 'Out of credit',
    });
  });

  test('on a meeting, opens the meeting', async () => {
    const { show, onRun } = setUp();
    onRun(run({ id: 42, kind: 'prep', taskId: null, meetingId: 7, conversationId: null }));
    await vi.waitFor(() => {
      expect(show).toHaveBeenCalledOnce();
    });
    expect(show.mock.calls[0]?.[0]).toMatchObject({
      title: 'Claude replied',
      subtitle: 'Weekly sync',
      body: '(no text)',
      hash: '#/c/7',
    });
  });

  test('a schedule’s run that failed before it made its TODO opens the schedule', async () => {
    const { show, onRun } = setUp();
    onRun(run({ id: 43, taskId: null, conversationId: null, scheduleId: 3, status: 'failed' }));
    await vi.waitFor(() => {
      expect(show).toHaveBeenCalledOnce();
    });
    expect(show.mock.calls[0]?.[0]).toMatchObject({
      title: 'Scheduled run failed: Monday inbox sweep',
      hash: '#/s/3',
    });
  });

  test('none when "Notify me" is Never, or you’re looking at that TODO', async () => {
    const never = setUp('off');
    never.onRun(run());
    const looking = setUp('all', true);
    looking.onRun(run());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(never.show).not.toHaveBeenCalled();
    expect(looking.show).not.toHaveBeenCalled();
  });
});

test('a snippet is one plain line of at most 160 characters', () => {
  expect(plainSnippet('```js\ncode\n```\n> **Done**, see [the doc](x)')).toBe('Done, see the doc');
  expect(plainSnippet('word '.repeat(50))).toHaveLength(160);
});
