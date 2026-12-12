// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import { listQuestionsQueryKey, listTasksQueryKey } from '@duet-lite/contract/react-query';
import type { Question, Task } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskQuestions } from './components/TaskQuestions.tsx';
import { batchWait } from './hooks/useQuestionAnswer.ts';
import { renderAt, task } from './testing.tsx';

const question = (id: number, taskId: number, text: string, options: string[] = []): Question => ({
  id,
  taskId,
  text,
  options,
  status: 'open',
  answer: null,
  createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-10T15:00:00Z',
});
const parent = task(12, { title: 'Plan the team offsite', isClaudeEnabled: true });
const venues = task(13, { title: 'Compare three venues', parentId: 12, isClaudeEnabled: true });
const other = task(15, { title: 'Summarize the customer survey' });
const open = [
  question(1, 12, 'What is the budget per person?', ['$500', '$800']),
  question(2, 12, 'Should partners be invited?'),
  question(3, 13, 'Which city?'),
  question(4, 15, 'Which survey?'),
];

let calls: { method: string; path: string; body: unknown }[];
// What the API keeps: an answered or dismissed question leaves the open list.
let saved: Question[];
let failing: boolean;
const fetch = vi.fn(async (request: Request) => {
  const path = new URL(request.url).pathname;
  if (failing)
    return Response.json({ error: { code: 'internal', message: 'Down' } }, { status: 500 });
  if (request.method === 'GET')
    return Response.json(
      path.endsWith('/conversations') ? [{ id: 2 }] : path === '/api/questions' ? saved : [],
    );
  const body: unknown = await request.json();
  calls.push({ method: request.method, path, body });
  const answered = /questions\/(\d+)$/.exec(path);
  if (answered) saved = saved.filter((one) => one.id !== Number(answered[1]));
  return Response.json({}, { status: request.method === 'POST' ? 201 : 200 });
});

const show = (which: Task, questions: Question[] = open) => {
  saved = questions;
  return renderAt(`/t/${which.id}`, {
    ui: <TaskQuestions task={which} />,
    data: [
      [listQuestionsQueryKey({ query: { status: 'open' } }), questions],
      [listTasksQueryKey(), [parent, venues, other]],
    ],
  });
};
const typeIn = (name: string) => screen.getByRole('textbox', { name: `Answer: ${name}` });
// Answers wait a moment for the next, to reach Claude together.
const told = { timeout: batchWait + 1000 };

beforeEach(() => {
  calls = [];
  failing = false;
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch as typeof globalThis.fetch });
});
afterEach(() => {
  cleanup();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('Open questions', () => {
  it('lists this TODO’s first, then the rest of its family’s, with where they’re from', async () => {
    show(venues);
    const panel = await screen.findByRole('region', { name: 'Open questions' });
    expect(panel.textContent).toContain('with its parent and sibling sub-TODOs');
    const items = [...panel.querySelectorAll('li')].map((li) => li.textContent);
    expect(items[0]).toContain('Which city?');
    expect(items[1]).toContain('#12 Plan the team offsite');
    expect(panel.textContent).toContain('From related TODOs');
    expect(panel.textContent).not.toContain('Which survey?');
  });

  it('is hidden when the family has none, and says when they can’t be loaded', async () => {
    show(other, []);
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Open questions' })).toBeNull();
    });
    cleanup();
    failing = true;
    renderAt('/t/12', { ui: <TaskQuestions task={parent} /> });
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('answers with an option and has Claude carry on, answers in a row reaching it as one', async () => {
    show(parent);
    fireEvent.click(await screen.findByRole('button', { name: '$800' }));
    fireEvent.change(typeIn('Should partners be invited?'), { target: { value: 'No' } });
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    fireEvent.keyDown(typeIn('Should partners be invited?'), { key: 'Enter' });
    await waitFor(() => {
      expect(calls).toEqual([
        { method: 'PATCH', path: '/api/questions/1', body: { status: 'answered', answer: '$800' } },
        { method: 'PATCH', path: '/api/questions/2', body: { status: 'answered', answer: 'No' } },
        {
          method: 'POST',
          path: '/api/conversations/2/messages',
          body: {
            body: '❓ What is the budget per person?\n\n**Answer:** $800\n\n❓ Should partners be invited?\n\n**Answer:** No',
          },
        },
      ]);
    }, told);
  });

  it('still tells Claude when the page closes mid-wait, and shows the question’s Markdown', async () => {
    show(parent, [question(5, 12, 'What’s the **budget**?')]);
    expect((await screen.findByText('budget')).tagName).toBe('STRONG');
    fireEvent.change(typeIn('What’s the **budget**?'), { target: { value: '$600' } });
    fireEvent.keyDown(typeIn('What’s the **budget**?'), { key: 'Enter' });
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(
      () => {
        expect(calls.at(-1)?.body).toEqual({
          body: '❓ What’s the **budget**?\n\n**Answer:** $600',
        });
      },
      { timeout: batchWait / 2 },
    );
  });

  it('applies without telling Claude, and dismisses', async () => {
    show(parent);
    fireEvent.click(await screen.findByRole('button', { name: '$500' }), { shiftKey: true });
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    // Once applied, it's no longer open.
    await waitFor(() => {
      expect(screen.queryByText('What is the budget per person?')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await new Promise((done) => setTimeout(done, batchWait + 200));
    expect(calls).toEqual([
      { method: 'PATCH', path: '/api/questions/1', body: { status: 'answered', answer: '$500' } },
      { method: 'PATCH', path: '/api/questions/2', body: { status: 'dismissed' } },
    ]);
    expect(screen.getByText('Dismissed — Claude won’t ask it again')).toBeTruthy();
  });

  it('needs an answer, and only saves it on a TODO Claude isn’t working', async () => {
    show({ ...parent, isClaudeEnabled: false });
    fireEvent.keyDown(await screen.findByRole('textbox', { name: /partners/ }), { key: 'Enter' });
    expect(screen.getByText('Type an answer')).toBeTruthy();
    fireEvent.change(typeIn('Should partners be invited?'), { target: { value: 'Yes' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Answer' })[1] as HTMLElement);
    expect(await screen.findByText('Answered')).toBeTruthy();
    await new Promise((done) => setTimeout(done, batchWait + 200));
    expect(calls.map((call) => call.method)).toEqual(['PATCH']);
  });
});
