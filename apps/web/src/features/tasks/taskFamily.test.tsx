// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import {
  listSubtasksQueryKey,
  listTasksQueryKey,
  listTaskTaskLinksQueryKey,
} from '@duet-lite/contract/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RelatedTodos, SubTodos } from './components/TaskFamily.tsx';
import { renderAt, task } from './testing.tsx';

const offsite = task(12, { title: 'Plan the team offsite' });
const venues = task(13, { title: 'Compare venues', parentId: 12, activeRunId: 9 });
const invite = task(14, {
  title: 'Draft the invitation',
  parentId: 12,
  status: 'done',
  snippet: 'The draft is ready.',
});
const shortlist = task(18, { title: 'Share the shortlist', isUnread: true });
const survey = task(15, { title: 'Summarize the survey', status: 'dismissed' });
const all = [offsite, venues, invite, shortlist, survey];
// Stored once: on #18 it's the same link, seen from the other end.
const link = { id: 1, taskId: 12, relatedTaskId: 18, createdAt: '2026-12-10T14:00:00Z' };

let calls: { method: string; url: string; body: unknown }[];
const fetch = vi.fn(async (request: Request) => {
  const body: unknown =
    request.method === 'GET' ? undefined : await request.json().catch(() => null);
  calls.push({ method: request.method, url: new URL(request.url).pathname, body });
  if (request.method === 'DELETE') return new Response(null, { status: 204 });
  if (request.method === 'POST') return Response.json({ ...link, id: 2 }, { status: 201 });
  return Response.json([link]);
});
const writes = () => calls.filter((call) => call.method !== 'GET');

const show = (ui: React.ReactNode, taskId = 12) =>
  renderAt(`/t/${taskId}`, {
    ui,
    data: [
      [listTasksQueryKey(), all],
      [listSubtasksQueryKey({ path: { taskId: 12 } }), [venues, invite]],
      [listTaskTaskLinksQueryKey({ path: { taskId } }), [link]],
    ],
  });

beforeEach(() => {
  calls = [];
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch as typeof globalThis.fetch });
});
afterEach(() => {
  cleanup();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('SubTodos', () => {
  it('lists them with how many are closed, what’s running and the latest gist', async () => {
    show(<SubTodos task={offsite} />);
    const panel = await screen.findByRole('region', { name: 'Sub-TODOs' });
    expect(panel.textContent).toContain('1/2 closed');
    expect(within(panel).getByRole('link', { name: /#13/ }).textContent).toContain(
      'Claude working',
    );
    expect(within(panel).getByRole('link', { name: /#14/ }).textContent).toContain(
      'The draft is ready.',
    );
  });

  it('isn’t shown on a sub-TODO, which can’t have its own', async () => {
    show(<SubTodos task={venues} />);
    await screen.findByText((_, node) => node?.tagName === 'BODY');
    expect(screen.queryByRole('region', { name: 'Sub-TODOs' })).toBeNull();
  });
});

describe('SubTodos when they can’t be loaded', () => {
  it('says so, with Try again', async () => {
    api.setConfig({ fetch: () => Promise.resolve(Response.json({}, { status: 500 })) });
    renderAt('/t/12', { ui: <SubTodos task={offsite} /> });
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Couldn’t load the sub-TODOs.',
    );
  });
});

describe('RelatedTodos', () => {
  it('shows the TODO at the other end of each link, from either side', async () => {
    show(<RelatedTodos task={shortlist} />, 18);
    const panel = await screen.findByRole('region', { name: 'Related' });
    expect(within(panel).getByRole('link', { name: /#12.*Plan the team offsite/ })).toBeTruthy();
  });

  it('links one by #number, offering only the TODOs not linked yet', async () => {
    const { container } = show(<RelatedTodos task={offsite} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Link' }));
    const options = [...container.querySelectorAll('datalist option')].map((o) =>
      o.getAttribute('value'),
    );
    expect(options).toEqual([
      '#13 Compare venues',
      '#14 Draft the invitation (done)',
      '#15 Summarize the survey (dismissed)',
    ]);
    const box = screen.getByRole('combobox', { name: 'Find a TODO to link' });
    fireEvent.change(box, { target: { value: '#15' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => {
      expect(writes()).toEqual([
        { method: 'POST', url: '/api/tasks/12/task-links', body: { relatedTaskId: 15 } },
      ]);
    });
  });

  it('links one picked from the list at once, and Escape closes the picker', async () => {
    show(<RelatedTodos task={offsite} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Link' }));
    const box = screen.getByRole('combobox', { name: 'Find a TODO to link' });
    fireEvent.change(box, { target: { value: '#13 Compare venues' } });
    await waitFor(() => {
      expect(writes()[0]?.body).toEqual({ relatedTaskId: 13 });
    });
    fireEvent.click(await screen.findByRole('button', { name: '+ Link' }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Find a TODO to link' }), {
      key: 'Escape',
    });
    expect(screen.queryByRole('combobox', { name: 'Find a TODO to link' })).toBeNull();
  });

  it('links once when a picked option is followed by Enter', async () => {
    show(<RelatedTodos task={offsite} />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Link' }));
    const box = screen.getByRole('combobox', { name: 'Find a TODO to link' });
    fireEvent.change(box, { target: { value: '#13 Compare venues' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => {
      expect(writes()).toHaveLength(1);
    });
  });

  it('unlinks one', async () => {
    show(<RelatedTodos task={offsite} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink #18' }));
    await waitFor(() => {
      expect(writes()).toEqual([{ method: 'DELETE', url: '/api/task-links/1', body: null }]);
    });
  });

  it('offers + Link related TODO when there are none', async () => {
    renderAt('/t/16', {
      ui: <RelatedTodos task={task(16)} />,
      data: [
        [listTasksQueryKey(), all],
        [listTaskTaskLinksQueryKey({ path: { taskId: 16 } }), []],
      ],
    });
    expect(await screen.findByRole('button', { name: '+ Link related TODO' })).toBeTruthy();
  });
});
