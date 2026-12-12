// @vitest-environment jsdom
import { getScheduleQueryKey } from '@duet-lite/contract/react-query';
import type { Schedule } from '@duet-lite/contract/types';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, renderPage } from '../../lib/testing.tsx';
import { NewSchedulePage, SchedulePage } from './index.ts';

// Invented, like the spec's examples.
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 2,
  title: 'Weekly digest',
  cron: '0 9 * * 1',
  cronDescription: 'Every Monday at 9:00 AM',
  cronError: null,
  instructions: 'Summarize what changed this week.',
  conversationId: null,
  cwd: '/Users/sam/work',
  isEnabled: true,
  lastRunAt: null,
  nextRunAt: null,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  ...over,
});
const preview = (description: string) => ({
  body: { isValid: true, description, nextRuns: ['2026-12-16T14:00:00Z'], error: null },
});
// As the client asks for it.
const cronPreview = (cron: string) =>
  `GET /api/cron-preview?expression=${encodeURIComponent(cron)}`;
const common = {
  'GET /api/app': { body: { defaultCwd: '/Users/sam/work' } },
  'GET /api/conversations': {
    body: [
      { id: 4, title: 'Venue ideas' },
      { id: 5, title: null },
    ],
  },
  [cronPreview('0 9 * * 1-5')]: preview('Every weekday at 9:00 AM'),
  [cronPreview('0 9 * * 3')]: preview('Every Wednesday at 9:00 AM'),
  [cronPreview('0 9 * * 1')]: preview('Every Monday at 9:00 AM'),
  [cronPreview('0 25 * * *')]: {
    body: { isValid: false, description: null, nextRuns: [], error: 'Hour 25 is out of range.' },
  },
};
const textbox = (name: string | RegExp) => screen.getByRole('textbox', { name });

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

describe('a new schedule', () => {
  it('picks when with a preset, previews it, and is made', async () => {
    const api = fakeApi({
      ...common,
      'POST /api/schedules': { status: 201, body: schedule({ id: 6 }) },
    });
    renderPage(NewSchedulePage, '/s/new');
    expect(await screen.findByText('Every weekday at 9:00 AM')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Repeats' }), {
      target: { value: 'weekly' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Day of the week' }), {
      target: { value: '3' },
    });
    expect((textbox('cron') as HTMLInputElement).value).toBe('0 9 * * 3');
    expect(await screen.findByText('Every Wednesday at 9:00 AM')).toBeTruthy();
    const create = screen.getByRole('button', { name: 'Create schedule' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(textbox(/Name/), { target: { value: 'Friday review' } });
    fireEvent.change(textbox(/Prompt for Claude/), { target: { value: 'What did I finish?' } });
    fireEvent.click(create);
    await findElsewhere('/s/6');
    expect(api.calls.find((call) => call.method === 'POST')?.body).toEqual({
      title: 'Friday review',
      cron: '0 9 * * 3',
      instructions: 'What did I finish?',
      conversationId: null,
      isEnabled: true,
    });
  });

  it('takes a custom cron, and says what’s wrong with it', async () => {
    fakeApi(common);
    renderPage(NewSchedulePage, '/s/new');
    const cron = await screen.findByRole<HTMLInputElement>('textbox', { name: 'cron' });
    expect(cron.readOnly).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Repeats' }), {
      target: { value: 'custom' },
    });
    expect(cron.readOnly).toBe(false);
    fireEvent.change(cron, { target: { value: '0 25 * * *' } });
    expect(await screen.findByText('Hour 25 is out of range.')).toBeTruthy();
  });

  it('posts into a conversation once one is picked', async () => {
    const api = fakeApi({
      ...common,
      'POST /api/schedules': { status: 201, body: schedule({ id: 6 }) },
    });
    renderPage(NewSchedulePage, '/s/new');
    fireEvent.change(await screen.findByRole('textbox', { name: /Name/ }), {
      target: { value: 'Check-in' },
    });
    fireEvent.change(textbox(/Prompt for Claude/), { target: { value: 'Anything new?' } });
    fireEvent.click(screen.getByRole('radio', { name: /posts into an existing conversation/ }));
    expect(screen.queryByRole('textbox', { name: 'Working directory' })).toBeNull();
    const create = screen.getByRole<HTMLButtonElement>('button', { name: 'Create schedule' });
    expect(create.disabled).toBe(true);
    const picker = screen.getByRole('combobox', { name: 'Conversation' });
    expect(await within(picker).findByRole('option', { name: 'Conversation 5' })).toBeTruthy();
    fireEvent.change(picker, { target: { value: '4' } });
    fireEvent.click(create);
    await findElsewhere('/s/6');
    expect(api.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      conversationId: 4,
    });
  });
});

describe('a schedule’s settings', () => {
  const routes = {
    ...common,
    'GET /api/schedules/2': { body: schedule() },
    'GET /api/schedules/2/runs': { body: [] },
    'GET /api/schedules/2/tasks': { body: [] },
  };

  it('saves, and keeps what’s typed when the schedule changes elsewhere', async () => {
    const api = fakeApi({
      ...routes,
      'PATCH /api/schedules/2': { body: schedule({ isEnabled: false }) },
    });
    const { queryClient } = renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    const prompt = await screen.findByRole('textbox', { name: /Prompt for Claude/ });
    fireEvent.change(prompt, { target: { value: 'List what shipped.' } });
    act(() => {
      queryClient.setQueryData(
        getScheduleQueryKey({ path: { scheduleId: 2 } }),
        schedule({ instructions: 'Changed elsewhere' }),
      );
    });
    expect(await screen.findByText(/changed while you were editing/)).toBeTruthy();
    expect((prompt as HTMLTextAreaElement).value).toBe('List what shipped.');
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(api.calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      title: 'Weekly digest',
      cron: '0 9 * * 1',
      instructions: 'List what shipped.',
      conversationId: null,
      cwd: '/Users/sam/work',
      isEnabled: false,
    });
  });

  it('shows the conversation it posts into, even one that isn’t listed', async () => {
    fakeApi({ ...routes, 'GET /api/schedules/2': { body: schedule({ conversationId: 7 }) } });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    const picker = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Conversation' });
    await within(picker).findByRole('option', { name: 'Venue ideas' });
    expect(picker.selectedOptions[0]?.textContent).toBe('Conversation 7');
  });

  it('needs a working directory once it has one', async () => {
    fakeApi(routes);
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    fireEvent.change(await screen.findByRole('textbox', { name: /Working directory/ }), {
      target: { value: '' },
    });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(
      true,
    );
  });

  it('shows what the API refused', async () => {
    fakeApi({
      ...routes,
      'PATCH /api/schedules/2': {
        status: 400,
        body: {
          error: { code: 'bad_request', message: 'That folder doesn’t exist.', details: null },
        },
      },
    });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect((await screen.findByText('That folder doesn’t exist.')).getAttribute('role')).toBe(
      'alert',
    );
  });

  it('deletes after asking', async () => {
    const api = fakeApi({ ...routes, 'DELETE /api/schedules/2': { status: 204 } });
    renderPage(SchedulePage, '/s/$scheduleId', '/s/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete schedule' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete the schedule “Weekly digest”?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete schedule' }));
    await findElsewhere('/s');
    await waitFor(() => {
      expect(api.calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/schedules/2' });
    });
  });
});
