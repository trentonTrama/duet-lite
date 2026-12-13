// @vitest-environment jsdom
import type { Prompt } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, renderPage } from '../../lib/testing.tsx';
import { useShortcuts } from '../../lib/useShortcuts.ts';
import { PromptButtons, PromptPalette } from './index.ts';

// Invented, like the spec's examples.
const base = {
  question: null,
  cwd: null,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
};
const prompts: Prompt[] = [
  {
    ...base,
    id: 1,
    title: 'After a meeting',
    icon: '📝',
    place: 'new-task',
    question: 'Which meeting?',
    instructions: 'Gather the notes.',
  },
  { ...base, id: 3, title: 'Dig deeper', icon: '🔎', place: 'task', instructions: 'Go further.' },
];
const routes = {
  'GET /api/prompts': { body: prompts },
  'POST /api/tasks': { status: 201, body: { id: 12 } },
  'POST /api/tasks/7/runs': { status: 201, body: { id: 40 } },
};

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
  // Nor scrolling.
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

describe('the prompt buttons', () => {
  it('ask first, then make a TODO in the project from the answer, and open it', async () => {
    const api = fakeApi(routes);
    renderPage(() => <PromptButtons place="new-task" projectId={3} />, '/p/3');
    const group = await screen.findByRole('group', { name: 'Prompts' });
    await within(group).findByRole('button', { name: /After a meeting/ });
    expect(within(group).queryByRole('button', { name: /Dig deeper/ })).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: /After a meeting/ }));
    const answer = screen.getByRole('textbox', { name: 'Which meeting?' });
    fireEvent.change(answer, { target: { value: ' Board review ' } });
    fireEvent.keyDown(answer, { key: 'Enter', metaKey: true });
    await findElsewhere('/t/12');
    expect(api.calls.find(({ method }) => method === 'POST')?.body).toEqual({
      promptId: 1,
      description: 'Board review',
      projectId: 3,
    });
  });

  it('post a prompt with no question into the open TODO at once', async () => {
    const api = fakeApi(routes);
    renderPage(() => <PromptButtons place="task" taskId={7} />, '/t/7');
    fireEvent.click(await screen.findByRole('button', { name: /Dig deeper/ }));
    expect(await screen.findByText('Dig deeper → sent to Claude')).toBeTruthy();
    expect(api.calls.find(({ method }) => method === 'POST')).toMatchObject({
      path: '/api/tasks/7/runs',
      body: { kind: 'prompt', promptId: 3, instructions: null },
    });
  });

  it('say when the run is refused', async () => {
    fakeApi({
      ...routes,
      'POST /api/tasks/7/runs': { status: 409, body: { error: { message: 'It’s archived.' } } },
    });
    renderPage(() => <PromptButtons place="task" taskId={7} />, '/t/7');
    fireEvent.click(await screen.findByRole('button', { name: /Dig deeper/ }));
    expect(await screen.findByText('It’s archived.')).toBeTruthy();
  });
});

// The page is drawn after the first render, so a test waits for it before pressing keys. A comes
// from the app's keymap.
function Palette() {
  useShortcuts();
  return (
    <>
      <p>Ready</p>
      <PromptPalette />
    </>
  );
}

describe('the palette', () => {
  it('opens on A, leaves TODO prompts out with no TODO open, and picks with 1–9', async () => {
    fakeApi(routes);
    renderPage(Palette, '/p');
    await screen.findByText('Ready');
    fireEvent.keyDown(document.body, { key: 'a' });
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['1📝 After a meetingnew TODO']);
    expect(screen.getByText('Open a TODO to use TODO prompts')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Prompt' }), { key: '1' });
    expect(await screen.findByRole('textbox', { name: 'Which meeting?' })).toBeTruthy();
  });

  it('makes a new TODO in the project whose page is open, once however often Run is pressed', async () => {
    const api = fakeApi(routes);
    renderPage(Palette, '/p/$projectId', '/p/3');
    await screen.findByText('Ready');
    fireEvent.keyDown(document.body, { key: 'a' });
    await screen.findByRole('option');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Prompt' }), { key: 'Enter' });
    const run = await screen.findByRole('button', { name: /Run/ });
    fireEvent.click(run);
    fireEvent.click(run);
    await findElsewhere('/t/12');
    const posts = api.calls.filter(({ method }) => method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toEqual({ promptId: 1, projectId: 3 });
  });

  it('runs a TODO prompt on the open TODO, filtered and picked with Enter', async () => {
    const api = fakeApi(routes);
    renderPage(Palette, '/t/$taskId', '/t/7');
    await screen.findByText('Ready');
    fireEvent.keyDown(document.body, { key: 'A' });
    const search = await screen.findByRole('combobox', { name: 'Prompt' });
    fireEvent.change(search, { target: { value: 'dig' } });
    await screen.findByRole('option');
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => {
      expect(api.calls.some(({ path }) => path === '/api/tasks/7/runs')).toBe(true);
    });
  });

  it('leaves A alone while typing', async () => {
    fakeApi(routes);
    renderPage(function Typing() {
      useShortcuts();
      return (
        <>
          <input aria-label="Notes" />
          <PromptPalette />
        </>
      );
    }, '/p');
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Notes' }), { key: 'a' });
    expect(screen.queryByRole('combobox', { name: 'Prompt' })).toBeNull();
  });
});
