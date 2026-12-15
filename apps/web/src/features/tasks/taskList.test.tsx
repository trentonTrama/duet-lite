// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import { listProjectsQueryKey, listTasksQueryKey } from '@duet-lite/contract/react-query';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ago } from '../../lib/ago.ts';
import { TaskList } from './components/TaskList.tsx';
import { groupTasks, noFilters } from './taskGroups.ts';
import { renderAt, task } from './testing.tsx';

const offsite = task(12, {
  title: 'Plan the team offsite',
  status: 'in-progress',
  projectId: 3,
  isUnread: true,
  lastActivityAt: '2026-12-10T16:00:00Z',
  counts: { openQuestions: 2, unreadConversations: 1 } as never,
});
const venues = task(13, {
  title: 'Compare three venues',
  parentId: 12,
  activeRunId: 101,
  lastActivityAt: '2026-12-11T08:00:00Z',
});
const invite = task(14, { title: 'Draft the invitation', parentId: 12, status: 'done' });
// A sub-TODO of a sub-TODO hangs off the top-level TODO.
const deeper = task(19, {
  title: 'Book the bus',
  parentId: 13,
  counts: { openQuestions: 1 } as never,
});
const survey = task(15, {
  title: 'Summarize the survey',
  description: 'Look for themes',
  lastActivityAt: '2026-12-09T10:00:00Z',
  counts: { pendingApprovals: 1, conversations: 3 } as never,
});
const tasks = [offsite, venues, invite, deeper, survey];

describe('groupTasks', () => {
  it('hangs every sub-TODO off its top-level TODO, oldest first, busiest family first', () => {
    const groups = groupTasks(tasks, { ...noFilters, status: 'all' });
    expect(groups.map((g) => g.root.id)).toEqual([12, 15]);
    expect(groups[0]?.kids.map((k) => k.id)).toEqual([13, 14, 19]);
    expect(groups[0]).toMatchObject({ kidRunning: true, kidQuestions: 1, kidUnread: 0 });
  });

  it('keeps a parent that doesn’t match, dimmed, for a sub-TODO that does', () => {
    const [group] = groupTasks(tasks, { ...noFilters, text: 'bus' });
    expect(group).toMatchObject({ rootHit: false, shown: [deeper] });
  });

  it('filters by status, unread, questions, project and text', () => {
    const ids = (filters: Partial<typeof noFilters>) =>
      groupTasks(tasks, { ...noFilters, ...filters }).flatMap((g) => [
        ...(g.rootHit ? [g.root.id] : []),
        ...g.shown.map((k) => k.id),
      ]);
    expect(ids({})).toEqual([12, 13, 19, 15]);
    expect(ids({ status: 'done' })).toEqual([14]);
    expect(ids({ status: 'unread' })).toEqual([12]);
    expect(ids({ status: 'questions' })).toEqual([12, 19]);
    expect(ids({ project: 3 })).toEqual([12]);
    expect(ids({ project: 'none' })).toEqual([13, 19, 15]);
    expect(ids({ text: '#15' })).toEqual([15]);
    expect(ids({ text: 'THEMES' })).toEqual([15]);
  });
});

describe('ago', () => {
  it('says it as today', () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    expect(ago('2026-12-10T11:59:30Z', now)).toBe('just now');
    expect(ago('2026-12-10T11:55:00Z', now)).toBe('5m ago');
    expect(ago('2026-12-10T09:00:00Z', now)).toBe('3h ago');
    expect(ago('2026-12-08T12:00:00Z', now)).toBe('2d ago');
  });
});

describe('TaskList', () => {
  const projects = [{ id: 3, key: 'OFF', title: 'Team offsite', status: 'active' }];
  const show = (path = '/', list: unknown = tasks) =>
    renderAt(path, {
      ui: <TaskList />,
      data: [
        [listTasksQueryKey(), list],
        [listProjectsQueryKey(), projects],
      ],
    });

  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('lists each TODO with its sub-TODOs, what’s waiting, and the current one marked', async () => {
    show('/t/13');
    const row = await screen.findByRole('link', { name: /#12/ });
    expect(row.textContent).toContain('OFF');
    expect(within(row).getByText('1 unread conversation')).toBeTruthy();
    expect(within(row).getByText('2 open questions')).toBeTruthy();
    const kids = screen.getByRole('list', { name: 'Sub-TODOs of #12' });
    expect(
      within(kids)
        .getByRole('link', { name: /Compare three venues/ })
        .getAttribute('aria-current'),
    ).toBe('page');
    expect(within(kids).getByText('Claude working')).toBeTruthy();
    // Done sub-TODOs drop off the Active list, and the list says so.
    expect(screen.getByText('1 more not shown by this filter')).toBeTruthy();
    expect(screen.getByRole('link', { name: /#15/ }).textContent).toContain('1 to approve');
  });

  it('counts unread and questions on their chips, and filters by them', async () => {
    show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Unread 1' }));
    expect(screen.queryByRole('link', { name: /#15/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Questions 3' }));
    expect(screen.getByRole('link', { name: /Book the bus/ })).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter TODOs' }), {
      target: { value: 'nothing like this' },
    });
    expect(screen.getByText('No TODOs match.')).toBeTruthy();
  });

  it('folds a parent’s sub-TODOs, and remembers it', async () => {
    show();
    const toggle = await screen.findByRole('button', { name: '3 sub-TODOs · 1 closed' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.queryByRole('list', { name: 'Sub-TODOs of #12' })).toBeNull();
    expect(localStorage.getItem('duet.collapsed')).toBe('[12]');
    // Folded, the parent says what its sub-TODOs are waiting on.
    expect(screen.getByText('1 open question')).toBeTruthy();
  });

  it('remembers the project filter', async () => {
    show();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Project' }), {
      target: { value: '3' },
    });
    expect(localStorage.getItem('duet.projectFilter')).toBe('3');
    expect(screen.queryByRole('link', { name: /#15/ })).toBeNull();
    // Filtered to the project, its key would say the same on every row.
    expect(screen.getByRole('link', { name: /#12/ }).textContent).not.toContain('OFF');
  });

  it('forgets a project filter whose project is gone', async () => {
    localStorage.setItem('duet.projectFilter', '4');
    show();
    expect(await screen.findByRole('link', { name: /#15/ })).toBeTruthy();
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Project' }).value).toBe('all');
  });

  it('keeps the open sub-TODO in view when its parent is folded', async () => {
    show('/t/13');
    fireEvent.click(await screen.findByRole('button', { name: '3 sub-TODOs · 1 closed' }));
    const kids = screen.getByRole('list', { name: 'Sub-TODOs of #12' });
    expect(
      within(kids)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([expect.stringContaining('Compare three venues')]);
  });

  it('keeps showing the list when a refresh fails', async () => {
    const { client } = show();
    await screen.findByRole('link', { name: /#12/ });
    api.setConfig({ fetch: () => Promise.resolve(new Response('{}', { status: 500 })) });
    await act(() => client.refetchQueries().catch(() => undefined));
    expect(screen.getByRole('link', { name: /#12/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    api.setConfig({ fetch: globalThis.fetch });
  });

  it('says when there are none yet', async () => {
    show('/', []);
    expect(await screen.findByText('No TODOs yet.')).toBeTruthy();
  });

  it('says so when they can’t be loaded, and tries again', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('{}', { status: 500 })));
    api.setConfig({ fetch });
    renderAt('/', { ui: <TaskList />, data: [[listProjectsQueryKey(), projects]] });
    expect(await screen.findByText('Loading TODOs…')).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load your TODOs.');
    fetch.mockResolvedValue(Response.json(tasks));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await Promise.resolve();
    });
    expect(await screen.findByRole('link', { name: /#12/ })).toBeTruthy();
    api.setConfig({ fetch: globalThis.fetch });
  });
});
