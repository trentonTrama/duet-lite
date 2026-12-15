// @vitest-environment jsdom
import type { Document } from '@duet-lite/contract/types';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeApi, renderAt } from '../../../lib/fakeApi.tsx';
import { TaskDocumentChips } from './TaskDocumentChips.tsx';

afterEach(cleanup);

const document = (id: number, over: Partial<Document> = {}): Document => ({
  id,
  taskId: 12,
  meetingId: null,
  conversationId: null,
  kind: 'artifact',
  name: `draft-${String(id)}.md`,
  mediaType: 'text/markdown',
  size: 120,
  isText: true,
  createdAt: '2026-12-11T09:02:00Z',
  updatedAt: '2026-12-11T09:02:00Z',
  ...over,
});

function show(documents: Document[]) {
  const calls = fakeApi({ 'GET /api/tasks/12/documents': { body: documents } });
  renderAt(<TaskDocumentChips taskId={12} />);
  return calls;
}
const chips = async () =>
  within(await screen.findByRole('group', { name: 'Documents of TODO #12' })).getAllByRole('link');

describe('a TODO’s document chips', () => {
  it('open each document, but not the lessons learned', async () => {
    show([
      document(1, { name: 'drafts/venue plan.md' }),
      document(2, { name: 'lessons-learned.md', kind: 'lessons' }),
    ]);
    const links = await chips();
    expect(links.map((link) => link.textContent)).toEqual(['drafts/venue plan.md']);
    expect(links[0]?.getAttribute('href')).toBe('#/t/12/a/drafts/venue%20plan.md');
  });

  it('show six, then link to the rest', async () => {
    show([1, 2, 3, 4, 5, 6, 7, 8].map((id) => document(id)));
    const links = await chips();
    expect(links).toHaveLength(7);
    expect(links[6]?.textContent).toBe('+2 more');
    expect(links[6]?.getAttribute('href')).toBe('#/t/12/artifacts');
  });

  it('show nothing while there are none', async () => {
    const calls = show([]);
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(screen.queryByRole('group')).toBeNull();
  });
});
