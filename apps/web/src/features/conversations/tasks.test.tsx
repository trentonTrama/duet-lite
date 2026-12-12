// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConversationTasks } from './components/ConversationTasks.tsx';
import { type Api, fakeApi, renderAt } from './testing.tsx';

afterEach(cleanup);

const tasksOf5 = 'GET /api/conversations/5/tasks';
const show = (api: Api) => {
  fakeApi(api);
  renderAt(<ConversationTasks conversationId={5} />);
};

describe('the TODOs that came out of a conversation', () => {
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
    expect(await screen.findByText('Loading…')).toBeTruthy();
    expect(
      await screen.findByText('None yet. Ask an agent to turn something into a TODO.'),
    ).toBeTruthy();
  });

  it('says when they can’t be loaded', async () => {
    show({ [tasksOf5]: { status: 500 } });
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load its TODOs.');
  });
});
