// @vitest-environment jsdom
import { client as api } from '@duet-lite/contract/client';
import { listQuestionsQueryKey, listTasksQueryKey } from '@duet-lite/contract/react-query';
import type { Question } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuestionInboxButton } from './components/QuestionInbox.tsx';
import { renderAt, task } from './testing.tsx';

const question = (id: number, taskId: number, text: string): Question => ({
  id,
  taskId,
  text,
  options: [],
  status: 'open',
  answer: null,
  createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-10T15:00:00Z',
});
const tasks = [
  task(12, { title: 'Plan the team offsite' }),
  task(13, { title: 'Compare three venues', parentId: 12 }),
  task(14, { title: 'Draft the invitation email', parentId: 12 }),
  task(15, { title: 'Summarize the customer survey' }),
  task(16, { title: 'Book last year’s venue', status: 'done' }),
];
const open = [
  question(1, 12, 'What is the budget per person?'),
  question(2, 13, 'Which city?'),
  question(3, 15, 'Which survey?'),
  question(4, 16, 'Was it good?'),
];

const fetch = vi.fn(() => Promise.resolve(Response.json([])));
const show = (count: number, questions = open) =>
  renderAt('/', {
    ui: <QuestionInboxButton count={count} />,
    data: [
      [listQuestionsQueryKey({ query: { status: 'open' } }), questions],
      [listTasksQueryKey(), tasks],
    ],
  });
const inbox = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /open question/ }));
  return screen.getByRole('dialog', { name: 'Open questions' });
};

beforeEach(() => {
  api.setConfig({ baseUrl: 'http://localhost', fetch: fetch });
});
afterEach(() => {
  cleanup();
  api.setConfig({ fetch: globalThis.fetch });
});

describe('Open questions inbox', () => {
  it('is only offered when there are some', async () => {
    show(0);
    await waitFor(() => {
      expect(screen.queryByRole('button')).toBeNull();
    });
    cleanup();
    show(1);
    expect(await screen.findByRole('button', { name: '? 1 open question' })).toBeTruthy();
  });

  it('groups every open question by top-level TODO, leaving out closed ones', async () => {
    show(3);
    const dialog = await inbox();
    expect(dialog.textContent).toContain('3 across 2 TODOs');
    const offsite = within(dialog).getByRole('region', { name: '#12 Plan the team offsite' });
    expect(offsite.textContent).toContain('+ 2 sub-TODOs');
    expect(offsite.textContent).toContain('What is the budget per person?');
    // A sub-TODO's question says where it's from.
    expect(within(offsite).getByRole('link', { name: '#13 Compare three venues' })).toBeTruthy();
    expect(
      within(dialog).getByRole('region', { name: '#15 Summarize the customer survey' }),
    ).toBeTruthy();
    expect(dialog.textContent).not.toContain('Was it good?');
  });

  it('says when there are none left, and closes on going to a TODO', async () => {
    show(1, []);
    expect((await inbox()).textContent).toContain('No open questions. 🎉');
    cleanup();
    const { router } = show(3, [
      ...open,
      question(5, 15, 'Is [this survey](https://example.com/survey) the one?'),
    ]);
    const dialog = await inbox();
    // A web link opens in its own tab and leaves the inbox be.
    fireEvent.click(within(dialog).getByRole('link', { name: 'this survey' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('link', { name: /#15/ }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/t/15');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes when the address changes, by Back or by hand', async () => {
    const { router } = show(3);
    await inbox();
    await router.navigate({ to: '/t/$taskId', params: { taskId: '12' } });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
