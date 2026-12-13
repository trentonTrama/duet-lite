// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import {
  getTaskQueryKey,
  listProjectsQueryKey,
  listTasksQueryKey,
} from '@duet-lite/contract/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskPage } from './components/TaskPage.tsx';
import { renderAt, task } from './testing.tsx';

const offsite = task(12, {
  title: 'Plan the team offsite',
  description: 'Two days, about **20 people**.',
  status: 'in-progress',
  projectId: 3,
});
const kid = task(13, { title: 'Compare venues', parentId: 12 });
// One prompt for a new TODO and one for the open TODO, invented like the spec's examples.
const promptBase = { question: null, cwd: null, createdAt: '', updatedAt: '', instructions: '' };
const prompts = [
  { ...promptBase, id: 1, title: 'After a meeting', icon: '📝', place: 'new-task' },
  { ...promptBase, id: 3, title: 'Dig deeper', icon: '🔎', place: 'task' },
];

// Every call the page makes, answered with the TODO as it would be after the change.
let calls: { method: string; url: string; body: unknown }[];
const fetch = vi.fn(async (request: Request) => {
  const body: unknown =
    request.method === 'GET' ? undefined : await request.json().catch(() => null);
  calls.push({ method: request.method, url: new URL(request.url).pathname, body });
  if (request.method === 'DELETE') return new Response(null, { status: 204 });
  if (request.url.endsWith('/api/tasks/99'))
    return Response.json(
      { error: { code: 'not_found', message: 'There is no such thing', details: {} } },
      { status: 404 },
    );
  if (request.url.endsWith('/api/tasks')) return Response.json([offsite, kid]);
  if (request.url.endsWith('/api/prompts')) return Response.json(prompts);
  if (
    /\/(subtasks|task-links|plan-steps|questions|documents|conversations|runs)(\?|$)/.test(
      request.url,
    )
  )
    return Response.json([]);
  return Response.json({ ...offsite, ...(body as object) });
});

const writes = () => calls.filter((call) => call.method !== 'GET').map((call) => call.body);

const show = (path = '/t/12', data = offsite) =>
  renderAt(path, {
    page: <TaskPage />,
    data: [
      [getTaskQueryKey({ path: { taskId: data.id } }), data],
      [listTasksQueryKey(), [offsite, kid]],
      [listProjectsQueryKey(), [{ id: 3, key: 'OFF', title: 'Team offsite', status: 'active' }]],
    ],
  });

beforeEach(() => {
  calls = [];
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch as typeof globalThis.fetch });
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('TaskPage', () => {
  it('shows the title, status, project, where it came from and the description', async () => {
    show('/t/13', kid);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toContain('#13');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe(
      'Compare venues',
    );
    expect(screen.getByRole('link', { name: /sub-TODO of #12/ }).getAttribute('href')).toBe(
      '/t/12',
    );
    expect(screen.getByText('No description.')).toBeTruthy();
  });

  it('saves the title on Enter, and puts it back on Escape', async () => {
    show();
    const title = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Plan the spring offsite' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    fireEvent.blur(title);
    await waitFor(() => {
      expect(calls).toContainEqual({
        method: 'PATCH',
        url: '/api/tasks/12',
        body: { title: 'Plan the spring offsite' },
      });
    });
    calls = [];
    fireEvent.change(title, { target: { value: 'Something else' } });
    fireEvent.keyDown(title, { key: 'Escape' });
    fireEvent.blur(title);
    expect(title.value).toBe('Plan the spring offsite');
    expect(calls).toEqual([]);
  });

  it('shows the prompts for the open TODO while Claude is on, and runs one', async () => {
    show();
    const group = await screen.findByRole('group', { name: 'Prompts' });
    const dig = await within(group).findByRole('button', { name: /Dig deeper/ });
    // Checked once they've loaded: a prompt that makes a new TODO isn't one for this TODO.
    expect(group.textContent).not.toContain('After a meeting');
    fireEvent.click(dig);
    await waitFor(() => {
      expect(calls).toContainEqual({
        method: 'POST',
        url: '/api/tasks/12/runs',
        body: { kind: 'prompt', promptId: 3, instructions: null },
      });
    });
  });

  it('hides the prompts while Claude is off for the TODO', async () => {
    show('/t/12', { ...offsite, isClaudeEnabled: false });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('group', { name: 'Prompts' })).toBeNull();
  });

  it('changes the status and the project', async () => {
    show();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Status' }), {
      target: { value: 'blocked' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), { target: { value: '' } });
    await waitFor(() => {
      expect(writes()).toEqual([{ status: 'blocked' }, { projectId: null }]);
    });
  });

  it('keeps a description being edited when the saved one changes', async () => {
    const { client } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description' });
    fireEvent.change(box, { target: { value: 'Three days.' } });
    act(() => {
      client.setQueryData(getTaskQueryKey({ path: { taskId: 12 } }), {
        ...offsite,
        description: 'Changed by Claude.',
      });
    });
    // Query tells the page on its next tick.
    expect(await screen.findByText(/It changed while you were editing/)).toBeTruthy();
    expect(box.value).toBe('Three days.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        method: 'PATCH',
        url: '/api/tasks/12',
        body: { description: 'Three days.' },
      });
    });
  });

  it('asks before deleting, says what happens to its sub-TODOs, and goes back to the list', async () => {
    const { router } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(screen.getByText('Its sub-TODO stays and becomes a top-level TODO.')).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(calls).toContainEqual({ method: 'DELETE', url: '/api/tasks/12', body: null });
  });

  it('marks it read when opened with the window in focus, and Mark unread holds', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    show('/t/12', { ...offsite, isUnread: true });
    await waitFor(() => {
      expect(calls).toContainEqual({
        method: 'PATCH',
        url: '/api/tasks/12',
        body: { isUnread: false },
      });
    });
    calls = [];
    fireEvent.click(screen.getByRole('button', { name: 'Mark unread' }));
    await waitFor(() => {
      expect(writes()).toEqual([{ isUnread: true }]);
    });
  });

  it('follows the saved title again after a save, even one that trimmed it', async () => {
    const { client } = show();
    const title = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Plan the offsite ' } });
    fireEvent.blur(title);
    await waitFor(() => {
      expect(title.value).toBe('Plan the offsite');
    });
    // Claude renames it later: that shows, since nothing is being typed.
    act(() => {
      client.setQueryData(getTaskQueryKey({ path: { taskId: 12 } }), {
        ...offsite,
        title: 'Offsite in March',
      });
    });
    await waitFor(() => {
      expect(title.value).toBe('Offsite in March');
    });
  });

  it('ends Mark unread’s hold once another TODO is opened', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { router, client } = show();
    client.setQueryData(getTaskQueryKey({ path: { taskId: 13 } }), kid);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark unread' }));
    await waitFor(() => {
      expect(writes()).toEqual([{ isUnread: true }]);
    });
    await act(() => router.navigate({ to: '/t/$taskId', params: { taskId: '13' } }));
    calls = [];
    client.setQueryData(getTaskQueryKey({ path: { taskId: 12 } }), { ...offsite, isUnread: true });
    await act(() => router.navigate({ to: '/t/$taskId', params: { taskId: '12' } }));
    await waitFor(() => {
      expect(writes()).toEqual([{ isUnread: false }]);
    });
  });

  it('says an address that isn’t a TODO’s number isn’t found', async () => {
    renderAt('/t/abc', { page: <TaskPage /> });
    expect(await screen.findByRole('heading', { name: 'TODO not found' })).toBeTruthy();
  });

  it('says so when the TODO isn’t there', async () => {
    renderAt('/t/99', { page: <TaskPage /> });
    expect(await screen.findByRole('heading', { name: 'TODO not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to your TODOs' })).toBeTruthy();
  });
});
