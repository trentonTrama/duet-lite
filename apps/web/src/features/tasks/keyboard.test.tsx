// @vitest-environment jsdom
import {
  listProjectsQueryKey,
  listQuestionsQueryKey,
  listTasksQueryKey,
} from '@duet-lite/contract/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useShortcuts } from '../../lib/useShortcuts.ts';
import { NewTaskButton, QuestionInboxShortcut, TaskList } from './index.ts';
import { renderAt, task } from './testing.tsx';

const tasks = [
  task(12, { title: 'Plan the team offsite', lastActivityAt: '2026-12-10T16:00:00Z' }),
  task(13, { title: 'Compare three venues', parentId: 12 }),
  task(120, { title: 'Order the team shirts', lastActivityAt: '2026-12-11T16:00:00Z' }),
  task(15, { title: 'Summarize the survey', lastActivityAt: '2026-12-09T10:00:00Z' }),
];

function Keys() {
  useShortcuts();
  return null;
}

const show = (path = '/') =>
  renderAt(path, {
    ui: (
      <>
        <Keys />
        <NewTaskButton />
        <QuestionInboxShortcut />
        <TaskList />
      </>
    ),
    data: [
      [listTasksQueryKey(), tasks],
      [listProjectsQueryKey(), []],
      [listQuestionsQueryKey({ query: { status: 'open' } }), []],
    ],
  });
const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });

describe('the keyboard on TODOs', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(cleanup);

  it('J and K move through the list as shown, sub-TODOs included', async () => {
    const { router } = show();
    await screen.findByRole('link', { name: /Plan the team offsite/ });
    const at = () => router.state.location.pathname;
    press('j');
    await waitFor(() => {
      expect(at()).toBe('/t/120');
    });
    press('j');
    await waitFor(() => {
      expect(at()).toBe('/t/12');
    });
    press('j');
    await waitFor(() => {
      expect(at()).toBe('/t/13');
    });
    press('k');
    await waitFor(() => {
      expect(at()).toBe('/t/12');
    });
  });

  it('J from another page goes to the list, and keys still work from a filter chip', async () => {
    const { router } = show('/');
    await screen.findByRole('link', { name: /Plan the team offsite/ });
    const chip = screen.getByRole('radio', { name: 'All' });
    act(() => {
      chip.focus();
    });
    press('j');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/t/120');
    });
  });

  it('N opens the New TODO form, Q the open questions, and / the filter', async () => {
    show('/t/12');
    await screen.findByRole('link', { name: /Plan the team offsite/ });
    press('n');
    expect(await screen.findByRole('dialog', { name: 'New TODO' })).toBeTruthy();
    // Not while a dialog is open: N here is for typing.
    press('q');
    expect(screen.queryByRole('dialog', { name: 'Open questions' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    press('q');
    expect(await screen.findByRole('dialog', { name: 'Open questions' })).toBeTruthy();
    // Escape, as the browser sends it to a modal dialog.
    fireEvent(screen.getByRole('dialog', { name: 'Open questions' }), new Event('cancel'));
    press('/');
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter TODOs' }));
    // Typing in it, the letters are letters.
    press('j');
    expect(
      screen.getByRole('link', { name: /Plan the team offsite/ }).getAttribute('aria-current'),
    ).toBe('page');
  });
});
