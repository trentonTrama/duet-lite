// @vitest-environment jsdom
import { listPromptsQueryKey } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, pending, renderPage } from '../../lib/testing.tsx';
import { PromptsPage } from './index.ts';

// Invented, like the spec's examples.
const prompt = (over: Partial<Prompt> = {}): Prompt => ({
  id: 1,
  title: 'After a meeting',
  icon: '📝',
  place: 'new-task',
  question: 'Which meeting?',
  instructions: 'Gather the notes and list my action items.',
  cwd: null,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  ...over,
});
const prompts = [
  prompt(),
  prompt({ id: 3, title: 'Dig deeper', icon: '🔎', place: 'task', question: null }),
];
const common = { 'GET /api/app': { body: { defaultCwd: '/Users/sam/work' } } };
const textbox = (name: string | RegExp) => screen.getByRole('textbox', { name });
const open = () => renderPage(PromptsPage, '/prompts');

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

describe('the prompts page', () => {
  it('lists each prompt with where it runs and whether it asks first', async () => {
    fakeApi({ ...common, 'GET /api/prompts': { body: prompts } });
    open();
    const list = await screen.findByRole('list', { name: 'Prompts' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(first?.textContent).toContain('After a meeting · new TODO · asks first');
    expect(second?.textContent).toContain('Dig deeper · on this TODO');
    expect(second?.textContent).not.toContain('asks first');
  });

  it('says when it is loading, empty or failed', async () => {
    fakeApi({ 'GET /api/prompts': pending });
    open();
    expect((await screen.findByRole('status')).textContent).toContain('Loading prompts…');
    cleanup();
    fakeApi({ 'GET /api/prompts': { body: [] } });
    open();
    expect(await screen.findByText('No prompts yet.')).toBeTruthy();
    cleanup();
    fakeApi({ 'GET /api/prompts': { status: 500, body: { error: { message: 'Disk full.' } } } });
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('Disk full.');
  });

  it('creates a prompt that runs on the open TODO, with no folder', async () => {
    const api = fakeApi({
      ...common,
      'GET /api/prompts': { body: [] },
      'POST /api/prompts': { status: 201, body: prompt({ id: 9 }) },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'New prompt' }));
    const create = screen.getByRole('button', { name: 'Create' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(textbox(/Button label/), { target: { value: ' Draft a reply ' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Runs as' }), {
      target: { value: 'task' },
    });
    expect(screen.queryByRole('textbox', { name: /Working directory/ })).toBeNull();
    fireEvent.change(textbox(/Prompt for Claude/), { target: { value: 'Draft a reply.' } });
    fireEvent.click(create);
    await waitFor(() => {
      expect(api.calls.find(({ method }) => method === 'POST')?.body).toEqual({
        title: 'Draft a reply',
        place: 'task',
        instructions: 'Draft a reply.',
        question: null,
        cwd: null,
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('edits a prompt and shows what the API refused', async () => {
    const api = fakeApi({
      ...common,
      'GET /api/prompts': { body: prompts },
      'PATCH /api/prompts/1': {
        status: 400,
        body: { error: { code: 'invalid', message: 'That folder doesn’t exist.' } },
      },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit After a meeting' }));
    expect(screen.getByRole('dialog', { name: 'Edit After a meeting' })).toBeTruthy();
    expect((textbox(/Ask me first/) as HTMLInputElement).value).toBe('Which meeting?');
    fireEvent.change(textbox(/Working directory/), { target: { value: '/nowhere' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain('That folder doesn’t exist.');
    expect(api.calls.at(-1)?.body).toMatchObject({ cwd: '/nowhere', question: 'Which meeting?' });
    // Changing a field clears it.
    fireEvent.change(textbox(/Working directory/), { target: { value: '/Users/sam' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the form open, unsaveable, when the prompt is deleted elsewhere', async () => {
    fakeApi({ ...common, 'GET /api/prompts': { body: prompts } });
    const { queryClient } = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Dig deeper' }));
    fireEvent.change(textbox(/Prompt for Claude/), { target: { value: 'Go further.' } });
    act(() => {
      queryClient.setQueryData(listPromptsQueryKey(), [prompts[0]]);
    });
    expect((await screen.findByRole('status')).textContent).toContain('deleted elsewhere');
    expect((textbox(/Prompt for Claude/) as HTMLTextAreaElement).value).toBe('Go further.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('keeps the list when a refetch fails', async () => {
    let fail = false;
    fakeApi({
      'GET /api/prompts': () =>
        Promise.resolve(
          fail
            ? new Response('{"error":{"message":"Disk full."}}', { status: 500 })
            : Response.json(prompts),
        ),
    });
    const { queryClient } = open();
    await screen.findByRole('list', { name: 'Prompts' });
    fail = true;
    await act(() => queryClient.refetchQueries({ queryKey: listPromptsQueryKey() }));
    expect(screen.getByRole('list', { name: 'Prompts' })).toBeTruthy();
  });

  it('deletes a prompt after asking', async () => {
    const api = fakeApi({
      ...common,
      'GET /api/prompts': { body: prompts },
      'DELETE /api/prompts/3': { status: 204 },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Dig deeper' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText('Delete the prompt “Dig deeper”?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete prompt' }));
    await waitFor(() => {
      expect(
        api.calls.some(({ method, path }) => method === 'DELETE' && path === '/api/prompts/3'),
      ).toBe(true);
    });
  });
});
