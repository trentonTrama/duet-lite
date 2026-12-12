// @vitest-environment jsdom
import type { Project, Task } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeApi, notFound, pending, renderPage } from '../../lib/testing.tsx';
import { ProjectList, ProjectPage } from './index.ts';

// Invented, like the spec's examples.
const project = (over: Partial<Project> = {}): Project => ({
  id: 3,
  key: 'OFF',
  title: 'Team offsite',
  status: 'active',
  brief: 'Two days in March for about 20 people.',
  cwd: null,
  contextFolder: null,
  counts: { tasks: 4, open: 3, closed: 1, unread: 1, running: 0 },
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-05T09:00:00Z',
  ...over,
});
const task = (id: number, title: string, status: Task['status']) =>
  ({ id, title, status, isUnread: false, lastActivityAt: `2026-12-0${id % 9}T09:00:00Z` }) as Task;
afterEach(cleanup);

describe('the sidebar list', () => {
  it('shows active projects first, with counts, unread and status', async () => {
    fakeApi({
      'GET /api/projects': {
        body: [
          project({ id: 4, key: 'KB', title: 'Knowledge base', status: 'paused' }),
          project({ counts: { tasks: 4, open: 3, closed: 1, unread: 2, running: 1 } }),
        ],
      },
    });
    renderPage(ProjectList, '/p/$projectId', '/p/4');
    const [first, second, ...rest] = await screen.findAllByRole('link', { name: /OFF|KB/ });
    if (!first || !second) throw new Error('Expected two projects');
    const items = [first, second, ...rest];
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Team offsite'),
      expect.stringContaining('Knowledge base'),
    ]);
    expect(within(first).getByText('2 unread')).toBeTruthy();
    expect(within(first).getByText('Running')).toBeTruthy();
    expect(within(first).getByText('3 open · 1 closed')).toBeTruthy();
    expect(within(second).getByText('Paused')).toBeTruthy();
    expect(second.getAttribute('aria-current')).toBe('page');
  });

  it('says so while loading, when empty, and when it fails', async () => {
    fakeApi({ 'GET /api/projects': pending });
    renderPage(ProjectList, '/p');
    expect((await screen.findByRole('status')).textContent).toBe('Loading projects…');
    cleanup();

    fakeApi({ 'GET /api/projects': { body: [] } });
    renderPage(ProjectList, '/p');
    expect(await screen.findByText(/No projects yet/)).toBeTruthy();
    cleanup();

    fakeApi({
      'GET /api/projects': {
        status: 500,
        body: { error: { code: 'internal', message: 'The database is locked.', details: null } },
      },
    });
    renderPage(ProjectList, '/p');
    expect((await screen.findByRole('alert')).textContent).toContain('The database is locked.');
  });
});

describe('a project page', () => {
  it('shows the brief and the TODOs', async () => {
    fakeApi({
      'GET /api/projects/3': { body: project() },
      'GET /api/projects/3/tasks': {
        body: [task(12, 'Plan the offsite', 'in-progress'), task(14, 'Draft the invite', 'done')],
      },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    expect(await screen.findByRole('heading', { level: 1, name: 'Team offsite' })).toBeTruthy();
    expect(screen.getByText('Two days in March for about 20 people.')).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Plan the offsite/ })).toBeTruthy();
    expect(screen.getByText('Done & dismissed')).toBeTruthy();
  });

  it('says when there’s no brief, and nothing open', async () => {
    fakeApi({
      'GET /api/projects/3': { body: project({ brief: '' }) },
      'GET /api/projects/3/tasks': { body: [] },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    expect(await screen.findByText(/No brief yet/)).toBeTruthy();
    expect(await screen.findByText('Nothing open.')).toBeTruthy();
  });

  it('says when the project isn’t there, or couldn’t load', async () => {
    const api404 = fakeApi({ 'GET /api/projects/9': notFound });
    renderPage(ProjectPage, '/p/$projectId', '/p/9');
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeTruthy();
    // Said at once, not after retrying.
    expect(api404.fetch).toHaveBeenCalledTimes(1);
    cleanup();

    fakeApi({ 'GET /api/projects/3': { status: 500, body: null } });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    // Any other failure is tried again, as everywhere, before it's shown.
    const alert = await screen.findByRole('alert', {}, { timeout: 10_000 });
    expect(alert.textContent).toContain('Couldn’t load the project.');
  }, 15_000);

  it('changes the status', async () => {
    const api = fakeApi({
      'GET /api/projects/3': { body: project() },
      'GET /api/projects/3/tasks': { body: [] },
      'PATCH /api/projects/3': { body: project({ status: 'done' }) },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    fireEvent.change(await screen.findByRole('combobox', { name: 'Status' }), {
      target: { value: 'done' },
    });
    await waitFor(() => {
      expect(api.calls).toContainEqual({
        method: 'PATCH',
        path: '/api/projects/3',
        body: { status: 'done' },
      });
    });
  });
});
