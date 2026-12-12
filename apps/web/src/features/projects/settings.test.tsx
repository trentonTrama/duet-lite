// @vitest-environment jsdom
import { getProjectQueryKey } from '@duet-lite/contract/react-query';
import type { ContextFile, Project } from '@duet-lite/contract/types';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, notFound, renderPage } from '../../lib/testing.tsx';
import { NewProjectPage, ProjectPage } from './index.ts';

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
const file = (path: string, size = 5210): ContextFile => ({
  path,
  size,
  updatedAt: '2026-03-20T12:00:00Z',
});

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(cleanup);

describe('the context folder', () => {
  it('lists the files, and previews one', async () => {
    fakeApi({
      'GET /api/projects/3': { body: project({ contextFolder: '/Users/sam/offsite' }) },
      'GET /api/projects/3/context-files': { body: [file('last-year/recap.md'), file('a.bin', 9)] },
      'GET /api/projects/3/context-files/last-year%2Frecap.md': {
        body: { ...file('last-year/recap.md'), text: '# Last year' },
      },
      'GET /api/projects/3/context-files/a.bin': { body: { ...file('a.bin', 9), text: null } },
      'GET /api/projects/3/tasks': { body: [] },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    expect(
      await screen.findByText(/2 files · Claude reads these on every TODO in OFF/),
    ).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /last-year\/recap\.md/ }));
    const preview = screen.getByRole('dialog', { name: 'last-year/recap.md' });
    expect(await within(preview).findByRole('heading', { name: 'Last year' })).toBeTruthy();
    fireEvent.click(within(preview).getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: /a\.bin/ }));
    expect(await screen.findByText(/it isn’t text, or it’s over 1 MB/)).toBeTruthy();
  });

  it('says when the folder is gone, empty, or not set', async () => {
    const gone = fakeApi({
      'GET /api/projects/3': { body: project({ contextFolder: '/Users/sam/gone' }) },
      'GET /api/projects/3/context-files': notFound,
      'GET /api/projects/3/tasks': { body: [] },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    expect((await screen.findByRole('alert')).textContent).toContain('doesn’t exist any more');
    // Said at once: a folder that's gone isn't asked for again.
    expect(gone.calls.filter((call) => call.path.endsWith('/context-files'))).toHaveLength(1);
    cleanup();

    fakeApi({
      'GET /api/projects/3': { body: project({ contextFolder: '/Users/sam/empty' }) },
      'GET /api/projects/3/context-files': { body: [] },
      'GET /api/projects/3/tasks': { body: [] },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    expect(await screen.findByText(/The folder is empty/)).toBeTruthy();
    cleanup();

    fakeApi({
      'GET /api/projects/3': { body: project() },
      'GET /api/projects/3/tasks': { body: [] },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    expect(await screen.findByText(/No context folder/)).toBeTruthy();
    // "Add one" opens the settings.
    fireEvent.click(screen.getByRole('button', { name: 'Add one' }));
    expect(screen.getByRole('heading', { name: 'OFF settings' })).toBeTruthy();
  });
});

describe('settings', () => {
  const routes = () => ({
    'GET /api/projects/3': { body: project() },
    'GET /api/projects/3/tasks': { body: [] },
    'GET /api/app': { body: { defaultCwd: '/Users/sam/work' } },
  });

  it('saves the fields, and keeps what’s typed when the project changes elsewhere', async () => {
    const api = fakeApi({
      ...routes(),
      'PATCH /api/projects/3': { body: project({ brief: 'Budget is $800 each.' }) },
    });
    const { queryClient } = renderPage(ProjectPage, '/p/$projectId', '/p/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    const brief = screen.getByRole('textbox', { name: 'Brief for Claude' });
    fireEvent.change(brief, { target: { value: 'Budget is $800 each.' } });
    // A live update brings a new copy while the brief is being edited.
    act(() => {
      queryClient.setQueryData(
        getProjectQueryKey({ path: { projectId: 3 } }),
        project({ brief: 'Changed elsewhere' }),
      );
    });
    expect((brief as HTMLTextAreaElement).value).toBe('Budget is $800 each.');
    expect(await screen.findByText(/changed while you were editing/)).toBeTruthy();
    expect((brief as HTMLTextAreaElement).value).toBe('Budget is $800 each.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved');
    expect(api.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      title: 'Team offsite',
      key: 'OFF',
      brief: 'Budget is $800 each.',
      contextFolder: null,
      cwd: null,
    });
    expect(await screen.findByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('checks the key, and shows what the API refused', async () => {
    fakeApi({
      ...routes(),
      'PATCH /api/projects/3': {
        status: 409,
        body: { error: { code: 'conflict', message: 'KB is taken.', details: null } },
      },
    });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    const key = screen.getByRole('textbox', { name: 'Key' });
    fireEvent.change(key, { target: { value: '1x' } });
    expect(screen.getByRole('alert').textContent).toContain('A letter, then');
    fireEvent.change(key, { target: { value: 'kb' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByText('KB is taken.')).getAttribute('role')).toBe('alert');
    fireEvent.change(key, { target: { value: 'KC' } });
    expect(screen.queryByText('KB is taken.')).toBeNull();
  });

  it('deletes after asking', async () => {
    const api = fakeApi({ ...routes(), 'DELETE /api/projects/3': { status: 204 } });
    renderPage(ProjectPage, '/p/$projectId', '/p/3');
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete project OFF?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete project' }));
    await findElsewhere('/p');
    expect(api.calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/projects/3' });
  });

  it('creates a project and opens it', async () => {
    const api = fakeApi({
      'GET /api/app': { body: { defaultCwd: '/Users/sam/work' } },
      'POST /api/projects': { status: 201, body: project({ id: 5, key: 'WEBSI' }) },
    });
    renderPage(NewProjectPage, '/p/new');
    expect(await screen.findByRole('heading', { name: 'New project' })).toBeTruthy();
    const create = screen.getByRole('button', { name: 'Create project' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'Website launch' },
    });
    fireEvent.click(create);
    await findElsewhere('/p/5');
    expect(api.calls.find((call) => call.method === 'POST')?.body).toEqual({
      title: 'Website launch',
      brief: '',
      contextFolder: null,
      cwd: null,
    });
  });
});
