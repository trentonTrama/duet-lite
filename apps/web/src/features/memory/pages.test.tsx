// @vitest-environment jsdom
import type { Memory } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, pending, renderPage } from '../../lib/testing.tsx';
import { MemoryItemPage, MemoryPage, NewMemoryPage } from './index.ts';

// Invented, like the spec's examples.
const memory = (over: Partial<Memory> = {}): Memory => ({
  id: 22,
  title: 'Priya Shah (operations)',
  body: 'Approves travel spending.',
  kind: 'person',
  projectId: 3,
  isPinned: false,
  taskId: 12,
  status: 'active',
  author: 'claude',
  isReviewed: false,
  createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-10T15:00:00Z',
  ...over,
});
const projects = [{ id: 3, key: 'OFF', title: 'Team offsite' }];
const routes = {
  'GET /api/memories/22': { body: memory() },
  'GET /api/projects': { body: projects },
  'PATCH /api/memories/22': { body: memory({ isReviewed: true }) },
  'DELETE /api/memories/22': { status: 204 },
};
const open = (path = '/mem/22') => renderPage(MemoryItemPage, '/mem/$memoryId', path);
const patches = (calls: { method: string; body: unknown }[]) =>
  calls.filter(({ method }) => method === 'PATCH').map(({ body }) => body);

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

describe('a memory’s page', () => {
  it('shows what it is, where it came from, and asks whether it’s right', async () => {
    const api = fakeApi(routes);
    open();
    expect(await screen.findByRole('heading', { name: 'Priya Shah (operations)' })).toBeTruthy();
    expect(await screen.findByText('OFF only')).toBeTruthy();
    expect(screen.getByRole('link', { name: '#12' }).getAttribute('href')).toContain('/t/12');
    expect(screen.getByText('Claude saved or changed this. Is it right?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(await screen.findByText('Kept')).toBeTruthy();
    expect(patches(api.calls)).toEqual([{ isReviewed: true }]);
  });

  it('pins, archives and deletes after asking', async () => {
    const api = fakeApi(routes);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Pin (always send first)' }));
    await screen.findByText('Pinned');
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await screen.findByText('Archived: Claude stops getting it');
    expect(patches(api.calls)).toEqual([{ isPinned: true }, { status: 'archived' }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1) as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Delete memory' }));
    await findElsewhere('/mem');
  });

  it('edits in place, from ?edit=true too, and marks it reviewed', async () => {
    const api = fakeApi(routes);
    const { router } = open('/mem/22?edit=true');
    const title = await screen.findByRole<HTMLInputElement>('textbox', { name: /Title/ });
    expect(title.value).toBe('Priya Shah (operations)');
    fireEvent.change(title, { target: { value: 'Priya Shah (ops)' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Pin/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    // Off the edit address, so a reload doesn't open the form again.
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
    expect(patches(api.calls)).toEqual([
      {
        title: 'Priya Shah (ops)',
        body: 'Approves travel spending.',
        kind: 'person',
        projectId: 3,
        isPinned: true,
        isReviewed: true,
      },
    ]);
  });

  it('says when it isn’t there, or is loading', async () => {
    fakeApi({ ...routes, 'GET /api/memories/22': pending });
    open();
    expect((await screen.findByRole('status')).textContent).toContain('Loading the memory…');
    cleanup();
    fakeApi({ 'GET /api/projects': { body: projects } });
    open('/mem/99');
    expect(await screen.findByRole('heading', { name: 'Memory not found' })).toBeTruthy();
  });
});

describe('a new memory', () => {
  it('is saved for a project and opens', async () => {
    const api = fakeApi({
      'GET /api/projects': { body: projects },
      'POST /api/memories': { status: 201, body: memory({ id: 30 }) },
    });
    renderPage(NewMemoryPage, '/mem/new');
    const save = await screen.findByRole<HTMLButtonElement>('button', { name: 'Save memory' });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), {
      target: { value: ' Venue contact ' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Kind' }), {
      target: { value: 'person' },
    });
    await screen.findByRole('option', { name: 'OFF · Team offsite' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Applies to' }), {
      target: { value: '3' },
    });
    fireEvent.click(save);
    await findElsewhere('/mem/30');
    expect(api.calls.find(({ method }) => method === 'POST')?.body).toEqual({
      title: 'Venue contact',
      body: '',
      kind: 'person',
      projectId: 3,
      isPinned: false,
    });
  });
});

describe('the preview', () => {
  it('shows what Claude gets, for a TODO outside any project or in one', async () => {
    fakeApi({
      'GET /api/settings': { body: { aboutMe: '', isMemoryAutoSaveOn: true } },
      'GET /api/memories': { body: [] },
      'GET /api/projects': { body: projects },
      'GET /api/memory-preview': {
        body: { text: 'All of it', memoryIds: [], length: 9, maxLength: 12000, availableCount: 0 },
      },
      'GET /api/memory-preview?projectId=3': {
        body: { text: 'Offsite', memoryIds: [22], length: 7, maxLength: 12000, availableCount: 1 },
      },
    });
    renderPage(MemoryPage, '/mem');
    fireEvent.click(await screen.findByRole('button', { name: /See exactly what Claude gets/ }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('All of it')).toBeTruthy();
    await within(dialog).findByRole('option', { name: /Team offsite/ });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'For' }), {
      target: { value: '3' },
    });
    expect(await within(dialog).findByText('Offsite')).toBeTruthy();
    await waitFor(() => {
      expect(dialog.textContent).toContain('1 of 1 memories');
    });
  });
});
