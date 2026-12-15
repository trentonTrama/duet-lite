// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConversationList } from './components/ConversationList.tsx';
import { conversation } from './fixtures.ts';
import { shortWhen } from './lib/time.ts';
import { fakeApi, renderAt } from '../../lib/fakeApi.tsx';

afterEach(cleanup);

const main = 'GET /api/conversations?isArchived=false';
const archived = 'GET /api/conversations?isArchived=true';

describe('the conversation list', () => {
  it('says it is loading, then shows each conversation with its latest message', async () => {
    fakeApi({
      [main]: {
        body: [
          conversation({ isUnread: true }),
          conversation({
            id: 4,
            title: null,
            blurb: 'Who has the quotes?',
            snippet: 'Bring the quotes.',
            replyCount: 1,
          }),
        ],
      },
    });
    renderAt(<ConversationList />);
    expect(await screen.findByText('Loading conversations…')).toBeTruthy();
    const unread = await screen.findByRole('link', { name: /Ideas for a spring event, unread/ });
    expect(unread.getAttribute('href')).toBe('/conversations/5');
    // One without a title yet is named by how it opens.
    const untitled = screen.getByRole('link', { name: /^Who has the quotes\?/ });
    expect(within(untitled).getByText('Bring the quotes.')).toBeTruthy();
    expect(within(untitled).getByText('1 reply')).toBeTruthy();
  });

  it('says when there are none', async () => {
    fakeApi({ [main]: { body: [] } });
    renderAt(<ConversationList />);
    expect(await screen.findByText('No conversations yet.')).toBeTruthy();
  });

  it('says when they can’t be loaded, and tries again', async () => {
    let fails = true;
    fakeApi({
      [main]: () => (fails ? { status: 500 } : { body: [conversation()] }),
    });
    renderAt(<ConversationList />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Couldn’t load the conversations.');
    fails = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /Ideas for a spring event/ })).toBeTruthy();
  });

  it('shows the archived ones behind a filter, and moves one back', async () => {
    const calls = fakeApi({
      [main]: { body: [] },
      [archived]: { body: [conversation({ isArchived: true })] },
      'PATCH /api/conversations/5': { body: conversation() },
    });
    renderAt(<ConversationList />);
    fireEvent.click(await screen.findByRole('button', { name: 'Archived', pressed: false }));
    expect(await screen.findByRole('heading', { name: 'Archived' })).toBeTruthy();
    fireEvent.click(
      await screen.findByRole('button', { name: 'More for Ideas for a spring event' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move back to the list' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/conversations/5',
        body: { isArchived: false },
      });
    });
    expect(await screen.findByText('Moved back to the list')).toBeTruthy();
  });

  it('archives one from the main list', async () => {
    const calls = fakeApi({
      [main]: { body: [conversation()] },
      'PATCH /api/conversations/5': { body: conversation({ isArchived: true }) },
    });
    renderAt(<ConversationList />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'More for Ideas for a spring event' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
    expect(await screen.findByText('Conversation archived')).toBeTruthy();
    expect(calls).toContainEqual({ key: 'PATCH /api/conversations/5', body: { isArchived: true } });
    // The row's menu is gone with it, so focus stays in the list.
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Conversations' }));
    });
  });
});

describe('shortWhen', () => {
  const now = new Date(2026, 11, 11, 15, 0);
  it('gives the time for today', () => {
    expect(shortWhen(new Date(2026, 11, 11, 9, 4).toISOString(), now)).toBe('09:04');
  });
  it('gives the day and month before that', () => {
    expect(shortWhen(new Date(2026, 11, 10, 9, 4).toISOString(), now)).toBe('10 DEC');
  });
});
