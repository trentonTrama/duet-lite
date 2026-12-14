// @vitest-environment jsdom
import { listMemoriesQueryKey } from '@duet-lite/contract/react-query';
import type { Memory, Settings } from '@duet-lite/contract/types';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, pending, renderPage } from '../../lib/testing.tsx';
import { MemoryList, MemoryPage } from './index.ts';

// Invented, like the spec's examples.
const memory = (over: Partial<Memory> = {}): Memory => ({
  id: 21,
  title: 'Prefers short emails',
  body: 'Three sentences at most.',
  kind: 'preference',
  projectId: null,
  isPinned: false,
  taskId: null,
  status: 'active',
  author: 'user',
  isReviewed: true,
  createdAt: '2026-10-01T09:00:00Z',
  updatedAt: '2026-10-01T09:00:00Z',
  ...over,
});
const memories = [
  memory(),
  memory({
    id: 22,
    title: 'Priya Shah (operations)',
    body: 'Approves travel spending.',
    kind: 'person',
    author: 'claude',
    taskId: 12,
    isReviewed: false,
    updatedAt: '2026-12-10T15:00:00Z',
  }),
  memory({ id: 23, title: 'Old office address', kind: 'fact', status: 'archived' }),
  memory({ id: 24, title: 'Board meets quarterly', kind: 'fact', isPinned: true }),
];
const settings = (over: Partial<Settings> = {}): Settings => ({
  aboutMe: 'I run the events team.',
  isMemoryAutoSaveOn: true,
  calendarSyncMinutes: 60,
  taskInstructions: '',
  conversationInstructions: '',
  meetingInstructions: '',
  ...over,
});
const routes = {
  'GET /api/memories': { body: memories },
  'GET /api/settings': { body: settings() },
  'GET /api/memory-preview': {
    body: { text: '…', memoryIds: [21], length: 400, maxLength: 12000, availableCount: 3 },
  },
};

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

const titles = (list: HTMLElement) =>
  within(list)
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('the sidebar list', () => {
  it('puts pinned first, then the ones to review, and leaves archived ones out', async () => {
    fakeApi(routes);
    renderPage(MemoryList, '/mem');
    const list = await screen.findByRole('list', { name: 'Memories' });
    expect(titles(list).map((text) => text.split(/Preference|Person|Fact/)[0])).toEqual([
      'Board meets quarterly',
      'Priya Shah (operations)New',
      'Prefers short emails',
    ]);
    expect(screen.getByRole('button', { name: 'To review 1' })).toBeTruthy();
  });

  it('filters by review, kind, archived and search', async () => {
    fakeApi(routes);
    renderPage(MemoryList, '/mem');
    const list = await screen.findByRole('list', { name: 'Memories' });
    fireEvent.click(screen.getByRole('button', { name: 'To review 1' }));
    expect(titles(list)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Archived 1' }));
    expect(titles(screen.getByRole('list', { name: 'Memories' }))[0]).toContain('Old office');
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search memory' }), {
      target: { value: 'travel priya' },
    });
    expect(titles(screen.getByRole('list', { name: 'Memories' }))[0]).toContain('Priya');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search memory' }), {
      target: { value: 'nothing like it' },
    });
    expect(screen.getByText('Nothing matches.')).toBeTruthy();
  });

  it('goes back to All when the archived ones are gone', async () => {
    fakeApi(routes);
    const { queryClient } = renderPage(MemoryList, '/mem');
    fireEvent.click(await screen.findByRole('button', { name: 'Archived 1' }));
    act(() => {
      queryClient.setQueryData(
        listMemoriesQueryKey(),
        memories.filter(({ status }) => status === 'active'),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Archived 1' })).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(titles(screen.getByRole('list', { name: 'Memories' }))).toHaveLength(3);
  });

  it('says when there are none, or they failed to load', async () => {
    fakeApi({ 'GET /api/memories': { body: [] } });
    renderPage(MemoryList, '/mem');
    expect(await screen.findByText(/No memories yet/)).toBeTruthy();
    cleanup();
    fakeApi({ 'GET /api/memories': { status: 500, body: { error: { message: 'Disk full.' } } } });
    renderPage(MemoryList, '/mem');
    expect((await screen.findByRole('alert')).textContent).toContain('Disk full.');
  });
});

describe('the memory page', () => {
  it('shows About me, and saves an edit with ⌘↵', async () => {
    const api = fakeApi({
      ...routes,
      'PATCH /api/settings': { body: settings({ aboutMe: 'I run events.' }) },
    });
    renderPage(MemoryPage, '/mem');
    expect(await screen.findByText('I run the events team.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const text = screen.getByRole('textbox', { name: 'About me' });
    fireEvent.change(text, { target: { value: 'I run events.' } });
    fireEvent.keyDown(text, { key: 'Enter', metaKey: true });
    expect(await screen.findByText('Saved: Claude gets it from the next message')).toBeTruthy();
    expect(api.calls.find(({ method }) => method === 'PATCH')?.body).toEqual({
      aboutMe: 'I run events.',
    });
    expect(screen.queryByRole('textbox', { name: 'About me' })).toBeNull();
  });

  it('starts an empty About me from the template, and Cancel drops it', async () => {
    fakeApi({ ...routes, 'GET /api/settings': { body: settings({ aboutMe: '' }) } });
    renderPage(MemoryPage, '/mem');
    fireEvent.click(await screen.findByRole('button', { name: 'Write it' }));
    const text = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'About me' });
    expect(text.value).toContain('## People I work with');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Write it' })).toBeTruthy();
  });

  it('turns auto-save off', async () => {
    const api = fakeApi({
      ...routes,
      'PATCH /api/settings': { body: settings({ isMemoryAutoSaveOn: false }) },
    });
    renderPage(MemoryPage, '/mem');
    const toggle = await screen.findByRole<HTMLInputElement>('switch', {
      name: 'Let Claude save memories as it works',
    });
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.checked).toBe(false);
    });
    expect(api.calls.find(({ method }) => method === 'PATCH')?.body).toEqual({
      isMemoryAutoSaveOn: false,
    });
  });

  it('lists what to review, and keeps one, all, or deletes one after asking', async () => {
    const api = fakeApi({
      ...routes,
      'PATCH /api/memories/22': { body: memory({ id: 22, isReviewed: true }) },
      'DELETE /api/memories/22': { status: 204 },
    });
    renderPage(MemoryPage, '/mem');
    const queue = await screen.findByRole('list', { name: 'To review' });
    expect(queue.textContent).toContain('Priya Shah (operations) Person · from #12');
    expect(screen.getByText(/^3 active · 1 fit in each run · ~/)).toBeTruthy();
    fireEvent.click(within(queue).getByRole('button', { name: /Keep/ }));
    await waitFor(() => {
      expect(api.calls.filter(({ method }) => method === 'PATCH')).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Keep all' }));
    expect(await screen.findByText('Kept them all')).toBeTruthy();
    fireEvent.click(within(queue).getByRole('button', { name: 'Delete Priya Shah (operations)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete memory' }));
    await waitFor(() => {
      expect(
        api.calls.some(({ method, path }) => method === 'DELETE' && path === '/api/memories/22'),
      ).toBe(true);
    });
    expect(api.calls.find(({ method }) => method === 'PATCH')?.body).toEqual({ isReviewed: true });
  });

  it('says when the settings are loading or failed', async () => {
    fakeApi({ ...routes, 'GET /api/settings': pending });
    renderPage(MemoryPage, '/mem');
    expect((await screen.findByRole('status')).textContent).toContain('Loading your settings…');
    cleanup();
    fakeApi({
      ...routes,
      'GET /api/settings': { status: 500, body: { error: { message: 'No.' } } },
    });
    renderPage(MemoryPage, '/mem');
    expect((await screen.findByRole('alert')).textContent).toContain('No.');
  });
});
