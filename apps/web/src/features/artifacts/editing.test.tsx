// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Artifacts } from './index.ts';
import { doc, fakeApi, renderWithApi, said } from './testApi.tsx';

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const href = (name: string | null) => (name === null ? '#/t/12/artifacts' : `#/t/12/a/${name}`);

describe('a new artifact', () => {
  it('makes a new Markdown file where it belongs, and opens it', async () => {
    const api = fakeApi((request) => {
      if (said(request) === 'GET /api/conversations/5/documents') return { body: [doc()] };
      if (said(request) === 'POST /api/conversations/5/documents')
        return {
          status: 201,
          body: doc({ id: 9, conversationId: 5, taskId: null, name: 'packing.md' }),
        };
      return undefined;
    });
    renderWithApi(<Artifacts owner={{ conversationId: 5 }} name={null} href={href} />, {
      inRouter: true,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New artifact' }));
    fireEvent.change(screen.getByRole('textbox', { name: /File name/ }), {
      target: { value: 'packing' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/t/12/a/packing.md');
    });
    const post = api.calls.find((call) => call.method === 'POST');
    expect(await post?.json()).toEqual({ name: 'packing.md', content: '# packing\n\n' });
  });
});

describe('editing and deleting', () => {
  // Edit waits for the file's text, so there's something to edit.
  const openEditor = async () => {
    await screen.findByRole('heading', { name: 'Travel' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  };

  const routes = (content: { text: string }) =>
    fakeApi((request) => {
      const what = said(request);
      if (what === 'GET /api/tasks/12/documents') return { body: [doc()] };
      if (what === 'GET /api/documents/1/content') return { body: content.text };
      if (what === 'PATCH /api/documents/1') return { body: doc() };
      if (what === 'DELETE /api/documents/1') return { status: 204 };
      return undefined;
    });

  it('saves with ⌘S from the version the edit started on', async () => {
    const api = routes({ text: '# Travel\n' });
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />, {
      inRouter: true,
    });
    await openEditor();
    const editor = await screen.findByRole('textbox', { name: 'Edit travel.md' });
    fireEvent.change(editor, { target: { value: '# Travel\n\nBus at 8:30.\n' } });
    fireEvent.keyDown(editor, { key: 's', metaKey: true });
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: 'Edit travel.md' })).toBeNull();
    });
    const patch = api.calls.find((call) => call.method === 'PATCH');
    expect(await patch?.json()).toEqual({
      content: '# Travel\n\nBus at 8:30.\n',
      lastSeenAt: '2026-12-10T15:00:00Z',
    });
  });

  it('never loses what’s typed when the file changes meanwhile', async () => {
    const content = { text: '# Travel\n' };
    routes(content);
    const { queryClient } = renderWithApi(
      <Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />,
      { inRouter: true },
    );
    await openEditor();
    const editor = await screen.findByRole('textbox', { name: 'Edit travel.md' });
    fireEvent.change(editor, { target: { value: 'Mine' } });
    // Claude changes the file, and a live event reads it again.
    content.text = '# Travel\n\nClaude’s version\n';
    await act(() => queryClient.invalidateQueries());
    await screen.findByText(/changed since you started editing/);
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit travel.md' }).value).toBe(
      'Mine',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Take the new version' }));
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit travel.md' }).value).toBe(
      '# Travel\n\nClaude’s version\n',
    );
  });

  it('keeps the edit when saving is refused because the file changed', async () => {
    const api = fakeApi((request) => {
      const what = said(request);
      if (what === 'GET /api/tasks/12/documents') return { body: [doc()] };
      if (what === 'GET /api/documents/1/content') return { body: '# Travel\n' };
      if (what === 'PATCH /api/documents/1')
        return {
          status: 409,
          body: { error: { code: 'conflict', message: 'It changed.', details: null } },
        };
      return undefined;
    });
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />, {
      inRouter: true,
    });
    await openEditor();
    const editor = await screen.findByRole('textbox', { name: 'Edit travel.md' });
    fireEvent.change(editor, { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /changed since you started editing/,
    );
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit travel.md' }).value).toBe(
      'Mine',
    );
    expect(api.calls.filter((call) => call.method === 'PATCH')).toHaveLength(1);
  });

  it('deletes only after asking', async () => {
    const api = routes({ text: '# Travel\n' });
    window.location.hash = '#/t/12/a/travel.md';
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />, {
      inRouter: true,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(api.calls.some((call) => call.method === 'DELETE')).toBe(false);
    const dialog = screen.getByRole('dialog', { name: 'Delete travel.md?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/t/12/artifacts');
    });
    expect(api.calls.filter((call) => call.method === 'DELETE').map(said)).toEqual([
      'DELETE /api/documents/1',
    ]);
  });

  it('reads an HTML file’s text only to edit it', async () => {
    const page = doc({ id: 40, name: 'page.html', mediaType: 'text/html' });
    const api = fakeApi((request) => {
      const what = said(request);
      if (what === 'GET /api/tasks/12/documents') return { body: [page] };
      if (what === 'GET /api/documents/40/content') return { body: '<p>Hi</p>', type: 'text/html' };
      return undefined;
    });
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="page.html" href={href} />, {
      inRouter: true,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const editor = await screen.findByRole<HTMLTextAreaElement>('textbox', {
      name: 'Edit page.html',
    });
    await waitFor(() => {
      expect(editor.value).toBe('<p>Hi</p>');
    });
    expect(api.calls.filter((call) => said(call) === 'GET /api/documents/40/content')).toHaveLength(
      1,
    );
  });

  it('asks before another page of the app drops unsaved changes', async () => {
    routes({ text: '# Travel\n' });
    const { router } = renderWithApi(
      <Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />,
      { inRouter: true },
    );
    await openEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Edit travel.md' }), {
      target: { value: 'Mine' },
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    // A blocked navigation never settles, so it isn't awaited.
    void router.navigate({ to: '/t/$taskId', params: { taskId: '3' } });
    await waitFor(() => {
      expect(confirm).toHaveBeenCalledWith('Discard unsaved changes to this artifact?');
    });
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit travel.md' }).value).toBe(
      'Mine',
    );
    confirm.mockRestore();
  });
});
