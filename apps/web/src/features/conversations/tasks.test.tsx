// @vitest-environment jsdom
import { listConversationMessagesQueryKey } from '@duet-lite/contract/react-query';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConversationTasks } from './components/ConversationTasks.tsx';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';

afterEach(cleanup);

const tasksOf5 = 'GET /api/conversations/5/tasks';
const show = (api: Api) => {
  fakeApi({ 'GET /api/conversations/5/messages': { body: [] }, ...api });
  renderAt(<ConversationTasks conversationId={5} />);
};

describe('the TODOs that came out of a conversation', () => {
  it('reads them again when a new message comes, as an agent says it added one', async () => {
    let added = false;
    const calls = fakeApi({
      [tasksOf5]: () => ({
        body: added ? [{ id: 16, title: 'Find venues for a spring event', status: 'open' }] : [],
      }),
      'GET /api/conversations/5/messages': () => ({
        body: added ? [{ id: 1 }, { id: 2 }] : [{ id: 1 }],
      }),
    });
    const { queryClient } = renderAt(<ConversationTasks conversationId={5} />);
    expect(await screen.findByText('None yet.')).toBeTruthy();
    added = true;
    await queryClient.invalidateQueries({
      queryKey: listConversationMessagesQueryKey({ path: { conversationId: 5 } }),
    });
    expect(
      await screen.findByRole('link', { name: 'Find venues for a spring event' }),
    ).toBeTruthy();
    expect(calls.filter(({ key }) => key === tasksOf5)).toHaveLength(2);
  });

  it('lists each with its status, linking to it', async () => {
    show({
      [tasksOf5]: {
        body: [
          { id: 16, title: 'Find venues for a spring event', status: 'in-progress' },
          { id: 18, title: 'Share the venue shortlist', status: 'done' },
        ],
      },
    });
    const section = await screen.findByRole('region', { name: 'TODOs from it' });
    const link = await within(section).findByRole('link', {
      name: 'Find venues for a spring event',
    });
    expect(link.getAttribute('href')).toBe('/t/16');
    expect(within(section).getByText('In progress')).toBeTruthy();
    expect(within(section).getByText('Done')).toBeTruthy();
  });

  it('says it is loading, then that there are none yet', async () => {
    show({ [tasksOf5]: { body: [] } });
    expect(await screen.findByText('Loading its TODOs…')).toBeTruthy();
    expect(await screen.findByText('None yet.')).toBeTruthy();
  });

  it('says when they can’t be loaded', async () => {
    show({ [tasksOf5]: { status: 500 } });
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load its TODOs.');
  });
});
