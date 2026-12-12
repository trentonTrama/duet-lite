// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import { listProjectsQueryKey, listSubtasksQueryKey } from '@duet-lite/contract/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewTaskButton } from './components/NewTask.tsx';
import { SubTodos } from './components/TaskFamily.tsx';
import { renderAt, task } from './testing.tsx';

const projects = [
  { id: 3, key: 'OFF', title: 'Team offsite', status: 'active', cwd: '/work/offsite' },
  { id: 4, key: 'OLD', title: 'Old project', status: 'done', cwd: null },
];
const parent = task(12, { title: 'Plan the team offsite', projectId: 3, cwd: '/work/offsite' });

let posted: unknown[];
const fetch = vi.fn(async (request: Request) => {
  if (request.method === 'POST') {
    posted.push(await request.json());
    return Response.json(task(20, { title: 'New one' }), { status: 201 });
  }
  return Response.json([]);
});

const show = (ui = <NewTaskButton />) =>
  renderAt('/', { ui, data: [[listProjectsQueryKey(), projects]] });
const open = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'New TODO' }));
};
const field = (name: string) => screen.getByLabelText(name, { exact: false });

beforeEach(() => {
  posted = [];
  localStorage.clear();
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch as typeof globalThis.fetch });
});
afterEach(() => {
  cleanup();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('New TODO', () => {
  it('needs a title or a description', async () => {
    show();
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Create/ }));
    expect(screen.getByText('Write a title or a description')).toBeTruthy();
    expect(posted).toEqual([]);
  });

  it('creates it with Claude planning it, opens it, and remembers the folder', async () => {
    const { router } = show();
    await open();
    fireEvent.change(field('Description'), { target: { value: 'Order team t-shirts' } });
    fireEvent.change(field('Working directory'), { target: { value: ' /work/shirts ' } });
    fireEvent.keyDown(field('Description'), { key: 'Enter', metaKey: true });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/t/20');
    });
    expect(posted).toEqual([
      {
        description: 'Order team t-shirts',
        isClaudeEnabled: true,
        projectId: null,
        cwd: '/work/shirts',
      },
    ]);
    expect(localStorage.getItem('duet.cwd')).toBe('/work/shirts');
  });

  it('keeps it a plain note when Claude isn’t to plan it, and Enter in the title creates it', async () => {
    show();
    await open();
    fireEvent.click(screen.getByRole('checkbox', { name: /Have Claude plan it/ }));
    fireEvent.change(field('Title'), { target: { value: 'Call the venue' } });
    fireEvent.keyDown(field('Title'), { key: 'Enter' });
    await waitFor(() => {
      expect(posted).toEqual([
        { title: 'Call the venue', description: '', isClaudeEnabled: false, projectId: null },
      ]);
    });
  });

  it('lands in the sidebar’s project, and a project fills in its folder', async () => {
    localStorage.setItem('duet.projectFilter', '3');
    show();
    await open();
    const project = field('Project') as HTMLSelectElement;
    expect(project.value).toBe('3');
    // Done projects aren't offered.
    expect([...project.options].map((o) => o.text)).toEqual(['No project', 'OFF · Team offsite']);
    fireEvent.change(project, { target: { value: '' } });
    fireEvent.change(project, { target: { value: '3' } });
    expect((field('Working directory') as HTMLInputElement).value).toBe('/work/offsite');
  });

  it('creates one TODO when ⌘↵ is pressed in the title', async () => {
    const { router } = show();
    await open();
    fireEvent.change(field('Title'), { target: { value: 'Call the venue' } });
    fireEvent.keyDown(field('Title'), { key: 'Enter', metaKey: true });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/t/20');
    });
    expect(posted).toHaveLength(1);
  });

  it('doesn’t use a sidebar filter for a project that no longer exists', async () => {
    localStorage.setItem('duet.projectFilter', '9');
    show();
    await open();
    expect((field('Project') as HTMLSelectElement).value).toBe('');
    fireEvent.change(field('Title'), { target: { value: 'Call the venue' } });
    fireEvent.click(screen.getByRole('button', { name: /Create/ }));
    await waitFor(() => {
      expect(posted).toEqual([
        { title: 'Call the venue', description: '', isClaudeEnabled: true, projectId: null },
      ]);
    });
  });

  it('adds a sub-TODO from its parent, in the parent’s project and folder', async () => {
    renderAt('/t/12', {
      ui: <SubTodos task={parent} />,
      data: [
        [listProjectsQueryKey(), projects],
        [listSubtasksQueryKey({ path: { taskId: 12 } }), []],
      ],
    });
    fireEvent.click(await screen.findByRole('button', { name: '+ Add sub-TODO' }));
    expect(screen.getByRole('dialog', { name: 'New sub-TODO of #12' })).toBeTruthy();
    fireEvent.change(field('Title'), { target: { value: 'Book the bus' } });
    fireEvent.click(screen.getByRole('button', { name: /Create/ }));
    await waitFor(() => {
      expect(posted).toEqual([
        {
          title: 'Book the bus',
          description: '',
          isClaudeEnabled: true,
          projectId: 3,
          cwd: '/work/offsite',
          parentId: 12,
        },
      ]);
    });
  });
});
