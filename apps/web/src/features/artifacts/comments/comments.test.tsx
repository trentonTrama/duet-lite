// @vitest-environment jsdom
import type { Conversation, Document } from '@duet-lite/contract/types';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Artifacts } from '../index.ts';
import { doc, fakeApi, renderWithApi, said } from '../testApi.tsx';
import { CommentableDocument } from './CommentableDocument.tsx';
import { passage, splitSections } from './sections.ts';

afterEach(cleanup);

const thread = (id: number, section: string | null, quote: string | null = null): Conversation => ({
  id,
  projectId: null,
  taskId: 12,
  meetingId: null,
  title: null,
  agentIds: [1],
  tags: [{ resource: 'document', resourceId: 1, section, quote }],
  isUnread: false,
  isArchived: false,
  blurb: `Thread ${String(id)}`,
  snippet: `The latest in ${String(id)}`,
  replyCount: 1,
  activeRunId: null,
  createdAt: '2026-12-10T16:20:00Z',
  updatedAt: '2026-12-10T16:20:00Z',
  lastMessageAt: '2026-12-10T16:20:00Z',
});

const text = '# Travel\n\nA bus leaves at 8:00.\n\n## Food\n\nLunch on the way.\n';

/** Shows `document` with `threads` as its owner's conversations, and records what's sent. */
function show(threads: Conversation[], document: Document = doc(), content = text) {
  const api = fakeApi((request) => {
    const what = said(request);
    if (request.method === 'GET' && what.endsWith('/conversations')) return { body: threads };
    if (request.method === 'POST' && what.endsWith('/conversations'))
      return { status: 201, body: thread(99, null) };
    return undefined;
  });
  renderWithApi(<CommentableDocument document={document} content={content} />);
  return api;
}

const posted = async (api: ReturnType<typeof fakeApi>) => {
  await waitFor(() => {
    expect(api.calls.some((call) => call.method === 'POST')).toBe(true);
  });
  const post = api.calls.find((call) => call.method === 'POST');
  return { to: post && said(post), body: (await post?.json()) as unknown };
};

describe('sections', () => {
  it('split at headings, not at a # in code, and keep the text before the first', () => {
    const sections = splitSections('Intro\n# One\nA\n```\n# not a heading\n```\n## **Two**\nB');
    expect(sections.map((section) => section.heading)).toEqual([null, 'One', 'Two']);
    expect(sections[1]?.source).toContain('# not a heading');
  });

  it('keep a passage on one line, at most 600 characters', () => {
    expect(passage('  a\n  b  ')).toBe('a b');
    expect(passage('x'.repeat(700))).toHaveLength(600);
  });
});

describe('comments on a document', () => {
  it('puts each thread under its section, and the rest on the whole document', async () => {
    show([thread(1, 'Food'), thread(2, null), thread(3, 'A heading that’s gone')]);
    expect(await screen.findByText('3 comment threads on this document')).toBeTruthy();
    const food = screen.getByRole('button', { name: 'Show 1 comment on “Food”' });
    expect(food.textContent).toBe('1');
    expect(screen.getByRole('button', { name: 'Comment on “Travel”' })).toBeTruthy();

    fireEvent.click(food);
    expect(screen.getByText('Thread 1')).toBeTruthy();
    expect(screen.queryByText('Thread 2')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Comment on the whole document · 2/ }));
    expect(screen.getByText('Thread 2')).toBeTruthy();
    expect(screen.getByText('Thread 3')).toBeTruthy();
    expect(
      screen.getAllByRole('link', { name: 'Open the conversation' })[0]?.getAttribute('href'),
    ).toBe('#/t/12/c/2');
  });

  it('starts a thread on a section in the TODO, tagged with the document and heading', async () => {
    const api = show([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Comment on “Food”' }));
    const box = screen.getByRole('textbox', { name: 'Comment on “Food”' });
    fireEvent.change(box, { target: { value: 'Somewhere vegetarian?' } });
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true });
    expect(await posted(api)).toEqual({
      to: 'POST /api/tasks/12/conversations',
      body: {
        tags: [{ resource: 'document', resourceId: 1, section: 'Food', quote: null }],
        body: 'Somewhere vegetarian?',
      },
    });
  });

  it('comments on a selected passage, quoting it', async () => {
    const api = show([]);
    const sentence = await screen.findByText('Lunch on the way.');
    const range = document.createRange();
    range.selectNodeContents(sentence);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    // jsdom lays nothing out.
    range.getBoundingClientRect = () => new DOMRect();
    fireEvent.mouseUp(sentence);
    fireEvent.click(screen.getByRole('button', { name: 'Comment on this' }));
    expect(screen.getByText('Lunch on the way.', { selector: 'blockquote' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Comment on this passage' }), {
      target: { value: 'Book it.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect((await posted(api)).body).toEqual({
      tags: [{ resource: 'document', resourceId: 1, section: 'Food', quote: 'Lunch on the way.' }],
      body: 'Book it.',
    });
  });

  it('on a meeting’s document, adds the thread to the meeting', async () => {
    const api = show([], doc({ taskId: null, meetingId: 1, id: 4, name: 'summary.md' }));
    fireEvent.click(await screen.findByRole('button', { name: /whole document/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Comment on the whole document' }), {
      target: { value: 'Add the budget.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect((await posted(api)).to).toBe('POST /api/meetings/1/conversations');
  });

  it('on a conversation’s document, starts a conversation of its own', async () => {
    const api = show(
      [],
      doc({ taskId: null, conversationId: 5, id: 10, name: 'notes.txt', mediaType: 'text/plain' }),
      'Plain notes',
    );
    // No headings in plain text, so no section buttons: the whole document, or a passage.
    expect(screen.queryByRole('button', { name: /Comment on “/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /whole document/ }));
    const box = screen.getByRole('textbox', { name: 'Comment on the whole document' });
    fireEvent.change(box, { target: { value: 'Tidy these.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect((await posted(api)).to).toBe('POST /api/conversations');
  });

  it('keeps what’s typed when sending fails, and says why', async () => {
    fakeApi((request) =>
      request.method === 'GET'
        ? { body: [] }
        : {
            status: 403,
            body: {
              error: { code: 'forbidden', message: 'Open duet-lite to comment.', details: null },
            },
          },
    );
    renderWithApi(<CommentableDocument document={doc()} content={text} />);
    fireEvent.click(await screen.findByRole('button', { name: /whole document/ }));
    const box = screen.getByRole('textbox', { name: 'Comment on the whole document' });
    fireEvent.change(box, { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Open duet-lite to comment.');
    expect(within(box.parentElement as HTMLElement).getByRole('textbox')).toHaveProperty(
      'value',
      'Mine',
    );
  });

  it('keeps a half-written comment when another place is opened, and gives it back', async () => {
    show([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Comment on “Food”' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Comment on “Food”' }), {
      target: { value: 'Half a thought' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Comment on “Travel”' }));
    expect(screen.queryByRole('textbox', { name: 'Comment on “Food”' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Comment on “Food”' }));
    expect(
      screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment on “Food”' }).value,
    ).toBe('Half a thought');
  });

  it('keeps a half-written comment when Claude adds a section above it', async () => {
    const file = { text };
    fakeApi((request) => {
      const what = said(request);
      if (what === 'GET /api/tasks/12/documents') return { body: [doc()] };
      if (what === 'GET /api/documents/1/content') return { body: file.text };
      return { body: [] };
    });
    const { queryClient } = renderWithApi(
      <Artifacts owner={{ taskId: 12 }} name="travel.md" href={() => '#'} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Comment on “Food”' }));
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment on “Food”' });
    fireEvent.change(box, { target: { value: 'Mine' } });
    // Claude adds a section before Food, and a live event reads the file again.
    file.text = text.replace('## Food', '## Budget\n\nTen.\n\n## Food');
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByRole('heading', { name: 'Budget' })).toBeTruthy();
    const after = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment on “Food”' });
    expect(after.value).toBe('Mine');
    expect(after).toBe(box);
  });
});
