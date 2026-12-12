// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ConversationPage } from './components/ConversationPage.tsx';
import { agent, conversation } from './fixtures.ts';
import { tagLabel } from './lib/tags.ts';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const passage = {
  resource: 'document' as const,
  resourceId: 1,
  section: 'Getting there',
  quote: 'A bus leaves at 8:00',
};
const meeting = { resource: 'meeting' as const, resourceId: 3, section: null, quote: null };
const tagged = conversation({ tags: [meeting, passage] });

const open = (api: Api = {}) => {
  const calls = fakeApi({
    'GET /api/conversations/5': { body: tagged },
    'GET /api/conversations/5/tasks': { body: [] },
    'GET /api/conversations/5/messages': { body: [] },
    'GET /api/agents': { body: [agent()] },
    'GET /api/meetings/3': { body: { id: 3, title: 'Venue walkthrough' } },
    'GET /api/tasks': {
      body: [
        { id: 12, title: 'Plan the team offsite' },
        { id: 13, title: 'Compare three venues' },
      ],
    },
    ...api,
  });
  renderAt(<ConversationPage />, '/conversations/5', '/conversations/$conversationId');
  return calls;
};

describe('a conversation’s tags', () => {
  it('shows each by its name where it has one, linking to it', async () => {
    open();
    const tags = await screen.findByRole('list', { name: 'Tags' });
    const link = await within(tags).findByRole('link', { name: 'Meeting: Venue walkthrough' });
    expect(link.getAttribute('href')).toBe('/c/3');
    // A passage's quote is read out too, not only shown on hover.
    expect(within(tags).getByText('Artifact: #1 · Getting there').textContent).toBe(
      'Artifact: #1 · Getting there: “A bus leaves at 8:00”',
    );
  });

  it('takes one off, keeping the others as they were', async () => {
    const calls = open({
      'PATCH /api/conversations/5': { body: conversation({ tags: [passage] }) },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Take off Meeting: Venue walkthrough' }),
    );
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/conversations/5',
        body: { tags: [passage] },
      });
    });
  });

  it('adds a TODO, offering only what isn’t tagged yet', async () => {
    const calls = open({
      'GET /api/conversations/5': {
        body: conversation({
          tags: [{ resource: 'task', resourceId: 12, section: null, quote: null }],
        }),
      },
      'GET /api/tasks/12': { body: { id: 12, title: 'Plan the team offsite' } },
      'PATCH /api/conversations/5': { body: conversation() },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Tag' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tag this conversation' });
    const select = within(dialog).getByRole('combobox', { name: 'TODO' });
    await within(dialog).findByRole('option', { name: 'Compare three venues' });
    expect(within(dialog).queryByRole('option', { name: 'Plan the team offsite' })).toBeNull();
    fireEvent.change(select, { target: { value: '13' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tag' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/conversations/5',
        body: {
          tags: [
            { resource: 'task', resourceId: 12, section: null, quote: null },
            { resource: 'task', resourceId: 13, section: null, quote: null },
          ],
        },
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('says when it couldn’t change them', async () => {
    open({ 'PATCH /api/conversations/5': { status: 500 } });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Take off Meeting: Venue walkthrough' }),
    );
    expect(await screen.findByText('Couldn’t change the tags. Try again.')).toBeTruthy();
  });
});

describe('tagLabel', () => {
  it('uses the number when there’s no name', () => {
    expect(tagLabel({ resource: 'agenda-item', resourceId: 2, section: null, quote: null })).toBe(
      'Agenda item: #2',
    );
  });
});
