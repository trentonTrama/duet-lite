// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import {
  listTaskDocumentsQueryKey,
  listTaskPlanStepsQueryKey,
} from '@duet-lite/contract/react-query';
import type { PlanStep } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskPlan } from './components/TaskPlan.tsx';
import { stepMessage } from './hooks/usePlanActions.ts';
import { renderAt, task } from './testing.tsx';

const step = (id: number, fields: Partial<PlanStep> = {}): PlanStep => ({
  id,
  taskId: 12,
  title: `Step ${id}`,
  notes: '',
  assignee: 'claude',
  position: id,
  isDone: false,
  waitingOn: null,
  conversationId: null,
  createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-10T15:00:00Z',
  ...fields,
});
const steps = [
  step(1, { title: 'Compare dates', isDone: true }),
  step(2, { title: 'Pick the dates', assignee: 'user', notes: 'March 9–10 or 10–11.' }),
  step(3, { title: 'Draft the invitation', conversationId: 5 }),
  step(4, { title: 'Book the venue', waitingOn: 'budget approved' }),
];
const row = (name: string) => screen.getByRole('button', { name: new RegExp(name) });
const offsite = task(12, { title: 'Plan the team offsite', isClaudeEnabled: true });

let calls: { method: string; path: string; body: unknown }[];
let conversations: { id: number; isArchived?: boolean }[];
let failPosts: boolean;
// What the API keeps: a tick sticks, as it would.
let saved: PlanStep[];
const fetch = vi.fn(async (request: Request) => {
  const path = new URL(request.url).pathname;
  if (request.method === 'GET')
    return Response.json(
      path.endsWith('/conversations') ? conversations : path.endsWith('/plan-steps') ? saved : [],
    );
  const body: unknown = await request.json();
  calls.push({ method: request.method, path, body });
  const patched = /plan-steps\/(\d+)$/.exec(path);
  if (patched)
    saved = saved.map((one) =>
      one.id === Number(patched[1]) ? { ...one, ...(body as Partial<PlanStep>) } : one,
    );
  if (failPosts && request.method === 'POST')
    return Response.json({ error: { code: 'internal', message: 'Down' } }, { status: 500 });
  return Response.json({}, { status: request.method === 'POST' ? 201 : 200 });
});

const show = (list: PlanStep[] = steps, which = offsite) =>
  renderAt('/t/12', {
    ui: <TaskPlan task={which} />,
    data: [[listTaskPlanStepsQueryKey({ path: { taskId: 12 } }), list]],
  });

beforeEach(() => {
  calls = [];
  conversations = [{ id: 7 }, { id: 2 }];
  failPosts = false;
  saved = steps;
  localStorage.clear();
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch as typeof globalThis.fetch });
});
afterEach(() => {
  cleanup();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('Action plan', () => {
  it('shows progress, what’s for you, what’s waiting and the open questions', async () => {
    show();
    const plan = await screen.findByRole('region', { name: 'Action plan' });
    expect(plan.textContent).toContain('1/4 done');
    expect(plan.textContent).toContain('1 for you');
    expect(plan.textContent).toContain('1 waiting');
    expect(plan.textContent).toContain('waiting on: budget approved');
    expect(screen.getByRole('button', { name: 'Re-plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '▶ Do it' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '🔓 Ready' })).toBeTruthy();
  });

  it('links the documents it made, with the plan folded too', async () => {
    const made = { id: 1, taskId: 12, meetingId: null, kind: 'artifact', name: 'invitation.md' };
    renderAt('/t/12', {
      ui: <TaskPlan task={offsite} />,
      data: [
        [listTaskPlanStepsQueryKey({ path: { taskId: 12 } }), steps],
        [listTaskDocumentsQueryKey({ path: { taskId: 12 } }), [made]],
      ],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Action plan' }));
    expect(screen.queryByRole('checkbox', { name: 'Compare dates' })).toBeNull();
    const chip = screen.getByRole('link', { name: 'invitation.md' });
    expect(chip.getAttribute('href')).toBe('#/t/12/a/invitation.md');
  });

  it('offers Plan it when there are no steps, and starts a plan run', async () => {
    show([]);
    expect(await screen.findByText('No action plan yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Plan it' }));
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'POST', path: '/api/tasks/12/runs', body: { kind: 'plan' } },
      ]);
    });
  });

  it('says Claude is planning, and holds the buttons, while a run is on', async () => {
    show([], { ...offsite, activeRunId: 3 });
    expect(await screen.findByText('Claude is working out a plan…')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Plan it' }).disabled).toBe(true);
  });

  it('ticking your step hands the plan back to Claude in the TODO’s first conversation', async () => {
    show();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Pick the dates' }));
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'PATCH', path: '/api/plan-steps/2', body: { isDone: true } },
        {
          method: 'POST',
          path: '/api/conversations/2/messages',
          body: { body: '✓ **Done:** Pick the dates' },
        },
      ]);
    });
  });

  it('ticking any other step just ticks it, and unticks a done one', async () => {
    show();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Draft the invitation' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Compare dates' }));
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'PATCH', path: '/api/plan-steps/3', body: { isDone: true } },
        { method: 'PATCH', path: '/api/plan-steps/1', body: { isDone: false } },
      ]);
    });
  });

  it('skips an archived conversation, and shows a tick at once', async () => {
    conversations = [{ id: 1, isArchived: true }, { id: 4 }];
    show();
    const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Pick the dates' });
    fireEvent.click(box);
    await waitFor(() => {
      expect(box.checked).toBe(true);
    });
    await waitFor(() => {
      expect(calls.at(-1)?.path).toBe('/api/conversations/4/messages');
    });
  });

  it('unticks your step again when Claude couldn’t be told', async () => {
    failPosts = true;
    show();
    const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Pick the dates' });
    fireEvent.click(box);
    await waitFor(() => {
      expect(calls.map((call) => [call.method, call.body])).toEqual([
        ['PATCH', { isDone: true }],
        ['POST', { body: '✓ **Done:** Pick the dates' }],
        ['PATCH', { isDone: false }],
      ]);
    });
    expect(await screen.findByText('Down')).toBeTruthy();
    await waitFor(() => {
      expect(box.checked).toBe(false);
    });
  });

  it('Do it asks in the step’s own conversation; Ready, with no conversation, starts one', async () => {
    conversations = [];
    show();
    fireEvent.click(await screen.findByRole('button', { name: '▶ Do it' }));
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    fireEvent.click(await screen.findByRole('button', { name: '🔓 Ready' }));
    await waitFor(() => {
      expect(calls).toEqual([
        {
          method: 'POST',
          path: '/api/conversations/5/messages',
          body: { body: '▶ **Do this step:** Draft the invitation' },
        },
        {
          method: 'POST',
          path: '/api/tasks/12/conversations',
          body: { body: '🔓 **Ready:** Book the venue' },
        },
      ]);
    });
  });

  it('opens a step for its details, with notes for Claude, Just tick it, and Ask', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Pick the dates' }));
    expect(screen.getByText('March 9–10 or 10–11.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(screen.getByText('Write a question first')).toBeTruthy();
    const notes = screen.getByLabelText('Notes');
    fireEvent.change(notes, { target: { value: 'Went with March 9–10' } });
    fireEvent.keyDown(notes, { key: 'Enter', metaKey: true });
    await waitFor(() => {
      expect(calls.at(-1)).toEqual({
        method: 'POST',
        path: '/api/conversations/2/messages',
        body: { body: '✓ **Done:** Pick the dates\n\nWent with March 9–10' },
      });
    });
    await waitFor(() => {
      expect(screen.queryByLabelText('Notes')).toBeNull();
    });

    fireEvent.click(row('Book the venue'));
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 'Escape' });
    expect(screen.queryByLabelText('Notes')).toBeNull();
  });

  it('hands a step over once, however fast it’s pressed', async () => {
    show();
    const doIt = await screen.findByRole('button', { name: '▶ Do it' });
    fireEvent.click(doIt);
    fireEvent.click(doIt);
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(calls).toHaveLength(1);
  });

  it('Just tick it ticks your step without handing it over', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Pick the dates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Just tick it' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('Notes')).toBeNull();
    });
    expect(calls).toEqual([{ method: 'PATCH', path: '/api/plan-steps/2', body: { isDone: true } }]);
  });

  it('folds away, and remembers it', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Action plan/ }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(localStorage.getItem('duet.planOpen')).toBe('false');
  });

  it('writes each button’s line as today', () => {
    const one = step(9, { title: 'Call the venue' });
    expect(stepMessage(one, 'ask', 'Which venue?')).toBe('Which venue?');
    expect(stepMessage(one, 'ready', '')).toBe('🔓 **Ready:** Call the venue');
  });
});
