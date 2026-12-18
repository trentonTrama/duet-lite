// @vitest-environment jsdom
import type { ActionItem, Conversation, Meeting, Person } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, renderPage } from '../../lib/testing.tsx';
import { PeopleList, PeoplePage, PersonPage } from './index.ts';

// Invented, like the spec's examples.
const person = (over: Partial<Person> = {}): Person => ({
  id: 1,
  name: 'Priya Shah',
  email: 'priya@example.com',
  notes: 'Approves travel spending.',
  meetingCount: 2,
  openActionItemCount: 1,
  lastMetAt: '2026-12-08T15:00:00Z',
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
  ...over,
});
const dana = person({
  id: 2,
  name: 'Dana Reyes',
  email: 'dana@example.com',
  notes: '',
  meetingCount: 0,
  openActionItemCount: 0,
  lastMetAt: null,
});
const item = (over: Partial<ActionItem>): ActionItem => ({
  id: 2,
  agendaId: 1,
  agendaItemId: null,
  taskId: null,
  title: 'Ask the lake house for a quote',
  owner: 'Priya',
  personId: 1,
  dueOn: '2026-12-14',
  status: 'open',
  createdAt: '2026-12-08T15:35:00Z',
  updatedAt: '2026-12-08T15:35:00Z',
  ...over,
});
const meeting = {
  id: 1,
  title: 'Offsite planning',
  startsAt: '2026-12-08T15:00:00Z',
  endsAt: '2026-12-08T15:30:00Z',
  isCancelled: false,
} as Meeting;
const conversation = {
  id: 9,
  title: 'Getting Priya’s sign-off',
  blurb: 'How should I bring up the budget?',
  lastMessageAt: '2026-12-11T09:05:00Z',
} as Conversation;

const routes = {
  'GET /api/people': { body: [dana, person()] },
  'GET /api/people/1': { body: person() },
  'GET /api/people/1/action-items': {
    body: [item({ id: 3, title: 'Send the venue list', status: 'done', taskId: 14 }), item({})],
  },
  'GET /api/people/1/meetings': { body: [meeting] },
  'GET /api/people/1/conversations': { body: [conversation] },
  'GET /api/agendas/1': { body: { id: 1, meetingId: 1 } },
  'GET /api/meetings/1': { body: meeting },
  'GET /api/tasks': { body: [{ id: 14, title: 'Book the venue' }] },
  'GET /api/agents': { body: [{ id: 1, handle: 'claude', name: 'Claude' }] },
};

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

describe('the sidebar list', () => {
  it('lists people by name, with what’s open and when you last met, and searches', async () => {
    fakeApi(routes);
    renderPage(PeopleList, '/people');
    const list = await screen.findByRole('list', { name: 'People' });
    const rows = within(list).getAllByRole('link');
    expect(rows.map((row) => row.firstElementChild?.textContent)).toEqual([
      'Dana Reyes',
      'Priya Shah',
    ]);
    expect(rows[0]?.textContent).toContain('not met yet');
    expect(rows[1]?.textContent).toContain('1 open');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search people' }), {
      target: { value: 'PRIYA@' },
    });
    expect(within(screen.getByRole('list', { name: 'People' })).getAllByRole('link')).toHaveLength(
      1,
    );
  });

  it('says when there’s nobody yet', async () => {
    fakeApi({ 'GET /api/people': { body: [] } });
    renderPage(PeopleList, '/people');
    expect(await screen.findByText(/added as your calendar syncs/)).toBeTruthy();
  });
});

describe('a person’s page', () => {
  it('shows their action items with meeting and TODO, open first, and their meetings', async () => {
    fakeApi(routes);
    renderPage(PersonPage, '/people/$personId', '/people/1');
    expect(await screen.findByRole('heading', { name: 'Priya Shah' })).toBeTruthy();
    expect(screen.getByText('Approves travel spending.')).toBeTruthy();
    const items = screen.getByRole('region', { name: 'Action items and TODOs' });
    await waitFor(() => {
      expect(within(items).getAllByRole('link', { name: 'Offsite planning' })).toHaveLength(2);
    });
    const boxes = within(items).getAllByRole('checkbox');
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([false, true]);
    expect(
      await within(items).findByRole('link', { name: /TODO #14.*Book the venue/ }),
    ).toBeTruthy();
    const meetings = screen.getByRole('region', { name: 'Meetings' });
    expect(within(meetings).getByRole('link', { name: 'Offsite planning' })).toBeTruthy();
  });

  it('marks an action item done', async () => {
    const api = fakeApi({
      ...routes,
      'PATCH /api/action-items/2': { body: item({ status: 'done' }) },
    });
    renderPage(PersonPage, '/people/$personId', '/people/1');
    const items = await screen.findByRole('region', { name: 'Action items and TODOs' });
    const open = await within(items).findByRole('checkbox', {
      name: 'Ask the lake house for a quote',
    });
    fireEvent.click(open);
    await waitFor(() => {
      expect(api.calls).toContainEqual({
        method: 'PATCH',
        path: '/api/action-items/2',
        body: { status: 'done' },
      });
    });
  });

  it('starts a conversation about them, tagged with them, and lists the ones there are', async () => {
    const api = fakeApi({
      ...routes,
      'POST /api/conversations': { status: 201, body: { ...conversation, id: 10 } },
    });
    renderPage(PersonPage, '/people/$personId', '/people/1');
    const section = await screen.findByRole('region', { name: 'Conversations' });
    expect(await within(section).findByText('Getting Priya’s sign-off')).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: 'Talk about Priya Shah' }));
    const dialog = await screen.findByRole('dialog', { name: 'A conversation about Priya Shah' });
    await waitFor(() => {
      expect(within(dialog).getByRole('checkbox', { name: /Claude/ })).toBeTruthy();
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /First message/ }), {
      target: { value: 'How do I ask for the budget?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await findElsewhere('/conversations/10');
    expect(api.calls.find(({ method }) => method === 'POST')?.body).toMatchObject({
      agentIds: [1],
      tags: [{ resource: 'person', resourceId: 1 }],
      body: 'How do I ask for the budget?',
    });
  });

  it('changes their notes, and says when they’re gone', async () => {
    const api = fakeApi({
      ...routes,
      'PATCH /api/people/1': { body: person({ notes: 'Back on March 10.' }) },
    });
    renderPage(PersonPage, '/people/$personId', '/people/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Notes/ }), {
      target: { value: 'Back on March 10.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Back on March 10.')).toBeTruthy();
    expect(api.calls.find(({ method }) => method === 'PATCH')?.body).toMatchObject({
      name: 'Priya Shah',
      email: 'priya@example.com',
      notes: 'Back on March 10.',
    });
    cleanup();
    fakeApi({});
    renderPage(PersonPage, '/people/$personId', '/people/7');
    expect(await screen.findByRole('heading', { name: 'Person not found' })).toBeTruthy();
  });
});

describe('adding a person', () => {
  it('adds them and opens their page', async () => {
    const api = fakeApi({
      'POST /api/people': { status: 201, body: person({ id: 3, name: 'Alex Kim' }) },
    });
    renderPage(PeoplePage, '/people');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), {
      target: { value: ' Alex Kim ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
    await findElsewhere('/people/3');
    expect(api.calls[0]?.body).toEqual({ name: 'Alex Kim', email: null, notes: '' });
  });
});
