// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ConversationPage } from './components/ConversationPage.tsx';
import { ConversationsHome } from './components/ConversationsHome.tsx';
import { agent, conversation, message } from './fixtures.ts';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';

afterEach(cleanup);
// jsdom's <dialog> has no showModal.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const agents = [
  agent(),
  agent({ id: 2, handle: 'researcher', name: 'Researcher', description: 'Finds things out.' }),
  agent({ id: 3, handle: 'editor', name: 'Editor', isEnabled: false }),
];

describe('starting a conversation', () => {
  const start = async (api: Api) => {
    const calls = fakeApi({ 'GET /api/agents': { body: agents }, ...api });
    const view = renderAt(<ConversationsHome />, '/conversations');
    fireEvent.click(await screen.findByRole('button', { name: 'New conversation' }));
    const dialog = await screen.findByRole('dialog', { name: 'New conversation' });
    // Claude is in it to begin with; an agent that's off isn't offered.
    expect(
      (await within(dialog).findByRole<HTMLInputElement>('checkbox', { name: /Claude/ })).checked,
    ).toBe(true);
    expect(within(dialog).queryByRole('checkbox', { name: /Editor/ })).toBeNull();
    return { calls, dialog, ...view };
  };

  it('starts one with its agents, title and first message, and opens it', async () => {
    const { calls, dialog, router } = await start({
      'POST /api/conversations': { status: 201, body: conversation({ id: 6 }) },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Researcher/ }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Title' }), {
      target: { value: ' Plan the spring event ' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'First message' }), {
      target: { value: 'What should we do first?' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/conversations/6');
    });
    expect(calls).toContainEqual({
      key: 'POST /api/conversations',
      body: { agentIds: [1, 2], title: 'Plan the spring event', body: 'What should we do first?' },
    });
  });

  it('leaves out a title and message the user didn’t give', async () => {
    const { calls, dialog } = await start({
      'POST /api/conversations': { status: 201, body: conversation({ id: 6 }) },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    await waitFor(() => {
      expect(calls).toContainEqual({ key: 'POST /api/conversations', body: { agentIds: [1] } });
    });
  });

  it('needs at least one agent', async () => {
    const { calls, dialog } = await start({});
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Claude/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Choose at least one agent.');
    expect(calls.some(({ key }) => key.startsWith('POST'))).toBe(false);
  });

  it('says when it couldn’t start, and stays open', async () => {
    const { dialog } = await start({ 'POST /api/conversations': { status: 500 } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Couldn’t start it. Try again.',
    );
  });
});

const page: Api = {
  'GET /api/conversations/5': { body: conversation() },
  'GET /api/conversations/5/tasks': { body: [] },
  'GET /api/conversations/5/messages': { body: [message()] },
  'GET /api/agents': { body: agents },
};
const open = (api: Api = {}) => {
  const calls = fakeApi({ ...page, ...api });
  renderAt(<ConversationPage />, '/conversations/5', '/conversations/$conversationId');
  return calls;
};

describe('changing a conversation’s agents', () => {
  it('saves the new list', async () => {
    const calls = open({ 'PATCH /api/conversations/5': { body: conversation({ agentIds: [1] }) } });
    fireEvent.click(await screen.findByRole('button', { name: 'Change agents' }));
    const dialog = await screen.findByRole('dialog', { name: 'Agents in this conversation' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Researcher/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/conversations/5',
        body: { agentIds: [1] },
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

describe('mentioning an agent', () => {
  const typeIn = async (text: string) => {
    const box = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
    // The agents must be loaded before the list can offer them.
    await screen.findByText('You · @claude · @researcher');
    fireEvent.change(box, { target: { value: text } });
    return box;
  };

  it('offers the conversation’s agents after @, and puts the chosen one in', async () => {
    const calls = open();
    const box = await typeIn('Can you check this @');
    const list = screen.getByRole('listbox', { name: 'Agents to mention' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Claude@claude', 'Researcher@researcher']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-activedescendant')).toBe(
      within(list).getByRole('option', { selected: true }).id,
    );
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('Can you check this @researcher ');
    expect(screen.queryByRole('listbox')).toBeNull();
    // Enter picked the agent; it didn't send.
    expect(calls.some(({ key }) => key.startsWith('POST'))).toBe(false);
  });

  it('narrows the list as the handle is typed, in either case', async () => {
    open();
    await typeIn('@Re');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Researcher@researcher',
    ]);
  });

  it('puts the list away on Escape, and isn’t offered inside a word', async () => {
    open();
    const box = await typeIn('@');
    expect(screen.getByText(/2 agents to mention/)).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    // Only for that @: a new one offers it again.
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.change(box, { target: { value: '@' } });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'sam@' } });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
