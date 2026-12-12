// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import {
  getDocumentContentQueryKey,
  listTaskDocumentsQueryKey,
} from '@duet-lite/contract/react-query';
import type { Document, Task } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskHeader } from './components/TaskHeader.tsx';
import { TaskLessons } from './components/TaskLessons.tsx';
import { renderAt, task } from './testing.tsx';

const offsite = task(12, { title: 'Plan the team offsite', lastRunStatus: 'done' });

let calls: { method: string; path: string; body: unknown }[];
let failing: string | null;
const fetch = vi.fn(async (request: Request) => {
  const path = new URL(request.url).pathname;
  if (request.method === 'GET')
    return Response.json(path.endsWith('/conversations') ? [{ id: 2 }] : []);
  calls.push({ method: request.method, path, body: await request.json() });
  if (path === failing) {
    failing = null;
    return Response.json({ error: { code: 'internal', message: 'Down' } }, { status: 500 });
  }
  return Response.json(path === '/api/tasks/12' ? { ...offsite, status: 'done' } : {}, {
    status: request.method === 'POST' ? 201 : 200,
  });
});

const header = (which: Task = offsite) =>
  renderAt('/t/12', { ui: <TaskHeader task={which} onMarkUnread={() => undefined} /> });
const wrapUp = async (which: Task = offsite) => {
  header(which);
  fireEvent.change(await screen.findByRole('combobox', { name: 'Status' }), {
    target: { value: 'done' },
  });
  return screen.getByRole('dialog', { name: 'Wrap up #12 · Plan the team offsite' });
};
const lessonsBox = () => screen.getByRole('checkbox', { name: /lessons learned/ });

beforeEach(() => {
  calls = [];
  failing = null;
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch as typeof globalThis.fetch });
});
afterEach(() => {
  cleanup();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('Wrap-up', () => {
  it('opens on Done, and keeps the notes and asks for lessons on ⌘↵', async () => {
    await wrapUp();
    // Nothing is saved until it's wrapped up.
    expect(calls).toEqual([]);
    expect(lessonsBox()).toHaveProperty('checked', true);
    const notes = screen.getByLabelText('Final notes');
    fireEvent.change(notes, { target: { value: 'Booked the lake venue.' } });
    fireEvent.keyDown(notes, { key: 'Enter', metaKey: true });
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'PATCH', path: '/api/tasks/12', body: { status: 'done' } },
        {
          method: 'POST',
          path: '/api/conversations/2/messages',
          body: { body: 'Booked the lake venue.', kind: 'wrap-up' },
        },
        { method: 'POST', path: '/api/tasks/12/runs', body: { kind: 'lessons' } },
      ]);
    });
    expect(await screen.findByText('Done · Claude is writing lessons learned')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('just marks it done with no notes and no lessons', async () => {
    await wrapUp();
    fireEvent.click(lessonsBox());
    fireEvent.click(screen.getByRole('button', { name: /Mark done/ }));
    expect(await screen.findByText('Marked done')).toBeTruthy();
    expect(calls.map((call) => call.path)).toEqual(['/api/tasks/12']);
  });

  it('offers no lessons when Claude never worked on it', async () => {
    await wrapUp({ ...offsite, lastRunStatus: null });
    expect(lessonsBox()).toHaveProperty('disabled', true);
    expect(screen.getByText('Claude never worked on it.')).toBeTruthy();
  });

  it('doesn’t post the notes twice when trying again after a failure', async () => {
    failing = '/api/tasks/12/runs';
    await wrapUp();
    fireEvent.change(screen.getByLabelText('Final notes'), { target: { value: 'Done.' } });
    fireEvent.click(screen.getByRole('button', { name: /Mark done/ }));
    expect((await screen.findAllByText('Down')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Mark done/ }));
    await waitFor(() => {
      expect(calls.map((call) => call.path)).toEqual([
        '/api/tasks/12',
        '/api/conversations/2/messages',
        '/api/tasks/12/runs',
        '/api/tasks/12/runs',
      ]);
    });
  });

  it('keeps notes changed after a failed try', async () => {
    failing = '/api/tasks/12/runs';
    await wrapUp();
    const notes = screen.getByLabelText('Final notes');
    fireEvent.change(notes, { target: { value: 'Done.' } });
    fireEvent.click(screen.getByRole('button', { name: /Mark done/ }));
    expect((await screen.findAllByText('Down')).length).toBeGreaterThan(0);
    fireEvent.change(notes, { target: { value: 'Done, venue booked.' } });
    fireEvent.click(screen.getByRole('button', { name: /Mark done/ }));
    await waitFor(() => {
      expect(
        calls.filter((call) => call.path.endsWith('/messages')).map((call) => call.body),
      ).toEqual([
        { body: 'Done.', kind: 'wrap-up' },
        { body: 'Done, venue booked.', kind: 'wrap-up' },
      ]);
    });
  });

  it('changes any other status at once', async () => {
    header();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Status' }), {
      target: { value: 'blocked' },
    });
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'PATCH', path: '/api/tasks/12', body: { status: 'blocked' } },
      ]);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

const lessonsDoc: Document = {
  id: 30,
  taskId: 12,
  meetingId: null,
  conversationId: null,
  kind: 'lessons',
  name: 'lessons-learned.md',
  mediaType: 'text/markdown',
  size: 40,
  isText: true,
  createdAt: '2026-12-11T15:00:00Z',
  updatedAt: '2026-12-11T15:00:00Z',
};
const done = { ...offsite, status: 'done' as const };
const lessons = (which: Task, documents: Document[] = []) =>
  renderAt('/t/12', {
    ui: <TaskLessons task={which} />,
    data: [
      [listTaskDocumentsQueryKey({ path: { taskId: 12 } }), documents],
      [getDocumentContentQueryKey({ path: { documentId: 30 } }), '**Ask about budget first.**'],
    ],
  });

describe('Lessons learned', () => {
  it('shows what Claude wrote on a done TODO, with Edit', async () => {
    lessons(done, [lessonsDoc]);
    expect((await screen.findByText('Ask about budget first.')).tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'Edit' }).getAttribute('href')).toContain(
      '/t/12/a/lessons-learned.md',
    );
  });

  it('offers to ask for them, says when Claude is writing them, and stays away otherwise', async () => {
    lessons(done);
    const ask = await screen.findByRole('button', { name: 'Ask Claude for lessons learned' });
    fireEvent.click(ask);
    fireEvent.click(ask);
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'POST', path: '/api/tasks/12/runs', body: { kind: 'lessons' } },
      ]);
    });
    cleanup();
    lessons({ ...done, activeRunId: 4 });
    expect(await screen.findByText('Claude is writing lessons learned…')).toBeTruthy();
    cleanup();
    lessons({ ...done, lastRunStatus: null });
    lessons(offsite, [lessonsDoc]);
    await new Promise((settle) => setTimeout(settle, 20));
    expect(screen.queryByRole('region', { name: 'Lessons learned' })).toBeNull();
  });
});
