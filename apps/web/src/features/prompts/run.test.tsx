// @vitest-environment jsdom
import type { Prompt } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, renderPage } from '../../lib/testing.tsx';
import { RunPromptPage } from './index.ts';

// Invented, like the spec's examples.
const base = {
  icon: '☀️',
  place: 'new-task' as const,
  question: null,
  cwd: null,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
};
const planDay: Prompt = { ...base, id: 4, title: 'Plan my day', instructions: 'What first?' };
const afterMeeting: Prompt = {
  ...base,
  id: 1,
  icon: '📝',
  title: 'After a meeting',
  question: 'Which meeting?',
  instructions: 'Gather the notes.',
};
const routes = {
  'GET /api/prompts/4': { body: planDay },
  'GET /api/prompts/1': { body: afterMeeting },
  'POST /api/tasks': { status: 201, body: { id: 12 } },
};
const open = (id: number) => renderPage(RunPromptPage, '/run/$promptId', `/run/${String(id)}`);
const posts = <Call extends { method: string }>(calls: Call[]) =>
  calls.filter(({ method }) => method === 'POST');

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

describe('running a prompt from the menu bar', () => {
  it('makes the TODO at once, once, and opens it in place of the page', async () => {
    const api = fakeApi(routes);
    const { router } = open(4);
    await findElsewhere('/t/12');
    expect(posts(api.calls)).toEqual([
      { method: 'POST', path: '/api/tasks', body: { promptId: 4 } },
    ]);
    // Back mustn't come here and run it again.
    expect(router.history.length).toBe(1);
  });

  it('asks first, then makes the TODO from the answer', async () => {
    const api = fakeApi(routes);
    open(1);
    const answer = await screen.findByRole('textbox', { name: 'Which meeting?' });
    fireEvent.change(answer, { target: { value: 'Board review' } });
    fireEvent.click(screen.getByRole('button', { name: /Run/ }));
    await findElsewhere('/t/12');
    expect(posts(api.calls)[0]?.body).toEqual({ promptId: 1, description: 'Board review' });
  });

  it('goes to the TODOs on Cancel, having run nothing', async () => {
    const api = fakeApi(routes);
    open(1);
    await screen.findByRole('textbox', { name: 'Which meeting?' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await findElsewhere('/');
    expect(posts(api.calls)).toEqual([]);
  });

  it('offers to try again when the TODO can’t be made', async () => {
    let tries = 0;
    const api = fakeApi({
      ...routes,
      'POST /api/tasks': () =>
        Promise.resolve(
          (tries += 1) === 1 ? Response.json({}, { status: 500 }) : Response.json({ id: 12 }),
        ),
    });
    open(4);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await findElsewhere('/t/12');
    expect(posts(api.calls)).toHaveLength(2);
  });

  it('says so for a prompt that’s gone, or one that runs on a TODO', async () => {
    fakeApi({ 'GET /api/prompts/3': { body: { ...planDay, id: 3, place: 'task' } } });
    open(9);
    expect(await screen.findByRole('heading', { name: 'Prompt not found' })).toBeTruthy();
    cleanup();
    const api = fakeApi({ 'GET /api/prompts/3': { body: { ...planDay, id: 3, place: 'task' } } });
    open(3);
    expect(await screen.findByText(/This prompt runs on a TODO/)).toBeTruthy();
    expect(posts(api.calls)).toEqual([]);
  });
});
