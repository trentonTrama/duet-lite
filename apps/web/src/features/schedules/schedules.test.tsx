// @vitest-environment jsdom
import type { Run, Schedule, Task } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeApi, notFound, pending, renderPage } from '../../lib/testing.tsx';
import { ScheduleList, SchedulePage } from './index.ts';

// Invented, like the spec's examples.
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 2,
  title: 'Weekly digest',
  cron: '0 9 * * 1',
  cronDescription: 'Every Monday at 9:00 AM',
  cronError: null,
  instructions: 'Summarize what changed this week.',
  conversationId: null,
  cwd: '/Users/sam/work',
  isEnabled: true,
  lastRunAt: null,
  nextRunAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  ...over,
});
const run = (over: Partial<Run>): Run =>
  ({
    id: 80,
    taskId: null,
    conversationId: null,
    scheduleId: 2,
    status: 'done',
    trigger: 'schedule',
    error: null,
    createdAt: '2026-12-07T14:00:00Z',
    ...over,
  }) as Run;

afterEach(cleanup);

describe('the sidebar list', () => {
  it('shows when each runs next, and marks paused and broken ones', async () => {
    fakeApi({
      'GET /api/schedules': {
        body: [
          schedule(),
          schedule({ id: 5, title: 'Daily check-in', isEnabled: false }),
          schedule({ id: 6, title: 'Odd one', cronError: 'Not five fields.' }),
        ],
      },
    });
    renderPage(ScheduleList, '/s/$scheduleId', '/s/5');
    const [weekly, daily, odd] = await screen.findAllByRole('link', {
      name: /digest|check-in|Odd/,
    });
    if (!weekly || !daily || !odd) throw new Error('Expected three schedules');
    expect(weekly.textContent).toContain('next in 2d');
    expect(within(daily).getByText('Paused')).toBeTruthy();
    expect(daily.getAttribute('aria-current')).toBe('page');
    expect(within(odd).getByText('Can’t run')).toBeTruthy();
  });

  it('says so while loading, when empty, and when it fails', async () => {
    fakeApi({ 'GET /api/schedules': pending });
    renderPage(ScheduleList, '/s');
    expect((await screen.findByRole('status')).textContent).toBe('Loading schedules…');
    cleanup();

    fakeApi({ 'GET /api/schedules': { body: [] } });
    renderPage(ScheduleList, '/s');
    expect(await screen.findByText(/No schedules yet/)).toBeTruthy();
    cleanup();

    fakeApi({
      'GET /api/schedules': {
        status: 500,
        body: { error: { code: 'internal', message: 'The database is locked.', details: null } },
      },
    });
    renderPage(ScheduleList, '/s');
    expect((await screen.findByRole('alert')).textContent).toContain('The database is locked.');
  });
});

describe('a schedule page', () => {
  const routes = (runs: Run[], tasks: Partial<Task>[] = []) => ({
    'GET /api/schedules/2': { body: schedule({ lastRunAt: '2026-12-07T14:00:00Z' }) },
    'GET /api/schedules/2/runs': { body: runs },
    'GET /api/schedules/2/tasks': { body: tasks },
  });

  it('lists the runs, linking each to what it made', async () => {
    fakeApi(
      routes(
        [
          run({ id: 82, taskId: 18, trigger: 'user', status: 'running' }),
          run({ id: 81, taskId: 12 }),
          run({ id: 80, conversationId: 4 }),
          run({ id: 79, status: 'failed', trigger: 'catch-up', error: 'The folder is gone.' }),
        ],
        [{ id: 18, title: 'Weekly digest · Dec 14' }],
      ),
    );
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    expect(await screen.findByRole('heading', { level: 1, name: 'Weekly digest' })).toBeTruthy();
    expect(screen.getByText(/Next run/)).toBeTruthy();
    const history = await screen.findByRole('region', { name: 'Run history' });
    expect(
      within(history)
        .getByRole('link', { name: /#18 Weekly digest/ })
        .getAttribute('href'),
    ).toBe('/t/18');
    // A TODO it didn't make, or no longer has, is still linked by number.
    expect(
      within(history)
        .getByRole('link', { name: /TODO #12/ })
        .getAttribute('href'),
    ).toBe('/t/12');
    expect(
      within(history)
        .getByRole('link', { name: /Posted in the conversation/ })
        .getAttribute('href'),
    ).toBe('/conversations/4');
    expect(within(history).getByText('Failed: The folder is gone.')).toBeTruthy();
    expect(within(history).getByText('catch-up')).toBeTruthy();
  });

  it('says when there are no runs, and when it can’t run', async () => {
    fakeApi({
      ...routes([]),
      'GET /api/schedules/2': {
        body: schedule({ isEnabled: false, cronError: 'Not five fields.' }),
      },
    });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    expect(await screen.findByText(/No runs yet/)).toBeTruthy();
    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Can’t run: Not five fields.');
  });

  it('still lists the runs when the TODOs’ titles don’t load', async () => {
    fakeApi({
      ...routes([run({ taskId: 18 })]),
      'GET /api/schedules/2/tasks': { status: 500, body: null },
    });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    expect(await screen.findByRole('link', { name: /TODO #18/ })).toBeTruthy();
  });

  it('says when the schedule isn’t there, at once', async () => {
    const api = fakeApi({ 'GET /api/schedules/9': notFound });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/9');
    expect(await screen.findByRole('heading', { name: 'Schedule not found' })).toBeTruthy();
    expect(api.fetch).toHaveBeenCalledTimes(1);
  });

  it('runs it now, and says which TODO it made', async () => {
    const api = fakeApi({
      ...routes([]),
      'POST /api/schedules/2/runs': { status: 201, body: run({ id: 113, taskId: 17 }) },
    });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Run now' }));
    expect(await screen.findByText('Started a run → TODO #17')).toBeTruthy();
    await waitFor(() => {
      // The runs are read again.
      expect(api.calls.filter((call) => call.path === '/api/schedules/2/runs')).toHaveLength(3);
    });
  });
});
