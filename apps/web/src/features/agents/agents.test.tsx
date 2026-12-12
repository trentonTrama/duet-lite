// @vitest-environment jsdom
import type { Agent } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Api, fakeApi, renderAt } from '../../lib/fakeApi.tsx';
import { AgentsPage } from './components/AgentsPage.tsx';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

// Invented, like the spec's examples.
const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 2,
  handle: 'researcher',
  name: 'Researcher',
  description: 'Finds things out.',
  instructions: 'Say where each fact came from.',
  isEnabled: true,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  ...over,
});
const conflict = {
  status: 409,
  body: { error: { code: 'conflict', message: 'Taken', details: {} } },
};

const open = (api: Api) => {
  const calls = fakeApi(api);
  renderAt(<AgentsPage />, '/agents');
  return calls;
};

describe('the agents page', () => {
  it('lists each agent with its handle, description and whether it answers', async () => {
    open({
      'GET /api/agents': {
        body: [
          agent(),
          agent({
            id: 3,
            handle: 'editor',
            name: 'Editor',
            description: 'Makes writing shorter.',
            isEnabled: false,
          }),
        ],
      },
    });
    expect(
      await screen.findByRole('heading', { level: 2, name: /^Researcher\s*@researcher$/ }),
    ).toBeTruthy();
    expect(screen.getByText('Finds things out.', { selector: 'p' })).toBeTruthy();
    expect(
      screen.getByRole<HTMLInputElement>('switch', { name: 'Researcher answers' }).checked,
    ).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Editor answers' }).checked).toBe(
      false,
    );
  });

  it('says it is loading, and when there are none', async () => {
    open({ 'GET /api/agents': { body: [] } });
    expect(await screen.findByText('Loading agents…')).toBeTruthy();
    expect(await screen.findByText('No agents yet.')).toBeTruthy();
  });

  it('says when they can’t be loaded', async () => {
    open({ 'GET /api/agents': { status: 500 } });
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load the agents.');
  });

  it('turns one off', async () => {
    const calls = open({
      'GET /api/agents': { body: [agent()] },
      'PATCH /api/agents/2': { body: agent({ isEnabled: false }) },
    });
    fireEvent.click(await screen.findByRole('switch', { name: 'Researcher answers' }));
    await waitFor(() => {
      expect(calls).toContainEqual({ key: 'PATCH /api/agents/2', body: { isEnabled: false } });
    });
  });

  it('adds one, checking its handle first', async () => {
    const calls = open({
      'GET /api/agents': { body: [] },
      'POST /api/agents': {
        status: 201,
        body: agent({ id: 4, handle: 'planner', name: 'Planner' }),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add an agent' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an agent' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), {
      target: { value: 'Planner' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Handle/ }), {
      target: { value: 'Planner' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('A lowercase letter');
    expect(calls.some(({ key }) => key.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Handle/ }), {
      target: { value: 'planner' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Instructions' }), {
      target: { value: 'Break big ideas into small tasks.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'POST /api/agents',
        body: {
          handle: 'planner',
          name: 'Planner',
          description: '',
          instructions: 'Break big ideas into small tasks.',
        },
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('says when a handle is taken', async () => {
    open({ 'GET /api/agents': { body: [] }, 'POST /api/agents': conflict });
    fireEvent.click(await screen.findByRole('button', { name: 'Add an agent' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an agent' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), {
      target: { value: 'Claude two' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Handle/ }), {
      target: { value: 'claude' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Another agent has that handle.',
    );
  });

  it('changes one, starting from what it was', async () => {
    const calls = open({
      'GET /api/agents': { body: [agent()] },
      'PATCH /api/agents/2': { body: agent({ description: 'Finds things out, with sources.' }) },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'More for Researcher' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change Researcher' });
    const description = within(dialog).getByRole<HTMLInputElement>('textbox', {
      name: 'What it’s good at',
    });
    expect(description.value).toBe('Finds things out.');
    fireEvent.change(description, { target: { value: 'Finds things out, with sources.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        key: 'PATCH /api/agents/2',
        body: {
          handle: 'researcher',
          name: 'Researcher',
          description: 'Finds things out, with sources.',
          instructions: 'Say where each fact came from.',
        },
      });
    });
  });

  it('deletes one after asking', async () => {
    const calls = open({
      'GET /api/agents': { body: [agent()] },
      'DELETE /api/agents/2': { status: 204 },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'More for Researcher' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Researcher?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(calls.map(({ key }) => key)).toContain('DELETE /api/agents/2');
    });
  });

  it('says to turn it off when it can’t be deleted', async () => {
    open({ 'GET /api/agents': { body: [agent()] }, 'DELETE /api/agents/2': conflict });
    fireEvent.click(await screen.findByRole('button', { name: 'More for Researcher' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Researcher?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'Turn it off instead.',
    );
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});
