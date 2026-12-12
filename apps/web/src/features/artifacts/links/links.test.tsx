// @vitest-environment jsdom
import type { WebLink } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doc, fakeApi, renderWithApi, said } from '../testApi.tsx';
import { Links } from './Links.tsx';
import { collect, linksMarkdown } from './useWebLinks.ts';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const link = (fields: Partial<WebLink>): WebLink => ({
  url: 'https://example.com/venues',
  text: null,
  messageId: null,
  documentId: null,
  ...fields,
});

const artifactHref = (name: string) => `#/t/12/a/${name}`;

function show(links: WebLink[], documents = [doc()]) {
  const api = fakeApi((request) => {
    const what = said(request);
    if (what === 'GET /api/tasks/12/web-links') return { body: links };
    if (what === 'GET /api/tasks/12/documents') return { body: documents };
    if (what === 'GET /api/messages/7')
      return {
        body: {
          id: 7,
          conversationId: 2,
          author: 'agent',
          agentId: 3,
          runId: 30,
          kind: 'message',
          body: 'See https://example.com/venues',
          createdAt: new Date().toISOString(),
        },
      };
    if (what === 'GET /api/agents/3') return { body: { id: 3, name: 'Researcher' } };
    if (request.method === 'POST') return { status: 201, body: doc({ id: 20, name: 'links.md' }) };
    if (request.method === 'PATCH') return { body: doc({ id: 20, name: 'links.md' }) };
    return undefined;
  });
  renderWithApi(<Links owner={{ taskId: 12 }} artifactHref={artifactHref} />);
  return api;
}

describe('collecting links', () => {
  it('lists each address once, with every place it was found, in the API’s order', () => {
    const collected = collect([
      link({ url: 'https://a.example', messageId: 7 }),
      link({ url: 'https://b.example', text: 'Bee', documentId: 1 }),
      link({ url: 'https://a.example', text: 'Aye', documentId: 1 }),
      link({ url: 'https://a.example', messageId: 7 }),
    ]);
    expect(collected).toEqual([
      {
        url: 'https://a.example',
        text: 'Aye',
        from: [
          { messageId: 7, documentId: null },
          { messageId: null, documentId: 1 },
        ],
      },
      { url: 'https://b.example', text: 'Bee', from: [{ messageId: null, documentId: 1 }] },
    ]);
  });

  it('writes Markdown as today, without brackets breaking a link', () => {
    expect(
      linksMarkdown(collect([link({ text: 'Venues [new]' }), link({ url: 'https://b.example' })])),
    ).toBe(
      '# Links\n\n- [Venues new](<https://example.com/venues>)\n- [https://b.example](<https://b.example>)\n',
    );
  });
});

describe('the links', () => {
  it('shows each link, its host, and where it came from', async () => {
    show([
      link({ documentId: 1 }),
      link({ messageId: 7 }),
      link({ url: 'https://www.example.org/menu', text: 'Menu' }),
    ]);
    const venues = await screen.findByRole('link', { name: /example\.com\/venues/ });
    expect(venues.getAttribute('href')).toBe('https://example.com/venues');
    expect(venues.getAttribute('target')).toBe('_blank');
    expect(venues.getAttribute('rel')).toBe('noopener noreferrer');
    const row = venues.closest('li') as HTMLElement;
    expect(within(row).getByRole('link', { name: 'travel.md' }).getAttribute('href')).toBe(
      '#/t/12/a/travel.md',
    );
    const message = await within(row).findByRole('link', { name: /Researcher · just now/ });
    expect(message.getAttribute('href')).toBe('#/t/12/c/2');
    const menu = screen.getByRole('link', { name: /Menu/ }).closest('li') as HTMLElement;
    expect(within(menu).getByText('example.org')).toBeTruthy();
    expect(within(menu).getByText(/from the description/)).toBeTruthy();
  });

  it('keeps a saved link whole when its address has brackets or spaces', () => {
    expect(linksMarkdown(collect([link({ url: 'https://example.com/Venue_(sports) a<b>' })]))).toBe(
      '# Links\n\n- [https://example.com/Venue_(sports) a<b>](<https://example.com/Venue_(sports)%20a%3Cb%3E>)\n',
    );
  });

  it('opens email without a new tab', async () => {
    show([link({ url: 'mailto:sam@example.com', text: 'Sam' })]);
    const sam = await screen.findByRole('link', { name: /Sam/ });
    expect(sam.hasAttribute('target')).toBe(false);
  });

  it('never makes a link of an address that isn’t the web or email', async () => {
    show([link({ url: 'javascript:alert(1)', text: 'Click' })]);
    expect(await screen.findByText('Click')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Click/ })).toBeNull();
  });

  it('says when there are none, and when they can’t be loaded', async () => {
    show([]);
    expect(await screen.findByText(/No links yet/)).toBeTruthy();
    cleanup();
    fakeApi(() => ({ status: 500, body: {} }));
    renderWithApi(<Links owner={{ meetingId: 1 }} artifactHref={artifactHref} />);
    expect(await screen.findByText('Couldn’t load the links.')).toBeTruthy();
  });

  it('saves them as links.md, writing over the one that’s there, and opens it', async () => {
    const api = show([link({ text: 'Venues' })], [doc(), doc({ id: 20, name: 'links.md' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Save as links.md' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/t/12/a/links.md');
    });
    const patch = api.calls.find((call) => call.method === 'PATCH');
    expect(patch && said(patch)).toBe('PATCH /api/documents/20');
    expect(await patch?.json()).toEqual({
      content: '# Links\n\n- [Venues](<https://example.com/venues>)\n',
    });
  });

  it('makes links.md when there isn’t one, and copies them as Markdown', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const api = show([link({ text: 'Venues' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy as Markdown' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        '# Links\n\n- [Venues](<https://example.com/venues>)\n',
      );
    });
    expect(await screen.findByText('Links copied')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save as links.md' }));
    await waitFor(() => {
      expect(api.calls.some((call) => said(call) === 'POST /api/tasks/12/documents')).toBe(true);
    });
  });
});
