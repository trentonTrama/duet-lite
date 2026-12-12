// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ArtifactBody } from './components/ArtifactBody.tsx';
import { artifactType, formatSize, newArtifactName, parseTable, starterContent } from './format.ts';
import { Artifacts } from './index.ts';
import { doc, fakeApi, renderWithApi, said } from './testApi.tsx';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const href = (name: string | null) => (name === null ? '#/t/12/artifacts' : `#/t/12/a/${name}`);

describe('how a file is read', () => {
  it('takes CSV quotes, doubled quotes and line breaks in cells as today', () => {
    expect(parseTable('a,b\n"x, y","say ""hi"""\n"two\nlines",z', ',')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', 'z'],
    ]);
    expect(parseTable('a\tb\r\n1\t2', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('knows a file by its media type, then its extension', () => {
    expect(artifactType(doc({ name: 'page', mediaType: 'text/html' }))).toBe('html');
    expect(artifactType(doc({ name: 'data.csv', mediaType: 'text/plain' }))).toBe('csv');
    expect(
      artifactType(doc({ name: 'a.png', mediaType: 'application/octet-stream', isText: false })),
    ).toBe('image');
    expect(artifactType(doc({ name: 'a.zip', mediaType: 'application/zip', isText: false }))).toBe(
      'binary',
    );
    expect(artifactType(doc({ name: 'notes.txt', mediaType: 'text/plain' }))).toBe('text');
    // A PDF's frame has no sandbox, so the name alone never makes one.
    expect(artifactType(doc({ name: 'x.pdf', mediaType: 'text/html' }))).toBe('html');
  });

  it('names and starts a new file as today', () => {
    expect(newArtifactName('  /research notes ')).toBe('research notes.md');
    expect(newArtifactName('data.csv')).toBe('data.csv');
    expect(newArtifactName('   ')).toBeNull();
    expect(starterContent('drafts/trip-plan.md')).toBe('# trip plan\n\n');
    expect(starterContent('data.csv')).toBe('');
    expect(formatSize(720)).toBe('720 B');
    expect(formatSize(1280)).toBe('1.3 KB');
  });
});

describe('ArtifactBody', () => {
  it('opens HTML in an empty sandbox, from the API, never inline', () => {
    const { container } = renderWithApi(
      <ArtifactBody
        document={doc({ id: 7, name: 'page.html', mediaType: 'text/html' })}
        content="<script>x</script>"
      />,
      { inRouter: false },
    );
    const frame = container.querySelector('iframe');
    expect(frame?.getAttribute('sandbox')).toBe('');
    expect(frame?.getAttribute('src')).toBe('/api/documents/7/content');
    expect(frame?.hasAttribute('srcdoc')).toBe(false);
    expect(container.querySelector('script')).toBeNull();
  });

  it('shows Markdown without its raw HTML, a table for CSV, and pretty JSON', () => {
    const { container, rerender } = renderWithApi(
      <ArtifactBody document={doc()} content={'# Travel\n\n<b>bold</b>'} />,
      { inRouter: false },
    );
    expect(screen.getByRole('heading', { name: 'Travel' })).toBeTruthy();
    expect(container.querySelector('b')).toBeNull();

    rerender(
      <ArtifactBody
        document={doc({ name: 'v.csv', mediaType: 'text/csv' })}
        content={'Venue,Seats\nHall,40'}
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Venue' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '40' })).toBeTruthy();

    rerender(
      <ArtifactBody
        document={doc({ name: 'a.json', mediaType: 'application/json' })}
        content={'{"a":1}'}
      />,
    );
    expect(container.querySelector('pre')?.textContent).toBe('{\n  "a": 1\n}');
  });

  it('shows an image by its address, and offers a binary file to download', () => {
    const { rerender } = renderWithApi(
      <ArtifactBody
        document={doc({ id: 3, name: 'map.png', mediaType: 'image/png', isText: false })}
        content=""
      />,
      { inRouter: false },
    );
    expect(screen.getByRole('img', { name: 'map.png' }).getAttribute('src')).toBe(
      '/api/documents/3/content',
    );
    rerender(
      <ArtifactBody
        document={doc({
          id: 4,
          name: 'a.zip',
          mediaType: 'application/zip',
          isText: false,
          size: 2048,
        })}
        content=""
      />,
    );
    expect(screen.getByText(/Binary file \(2\.0 KB\)/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe(
      '/api/documents/4/content',
    );
  });
});

describe('the list', () => {
  it('shows loading, then each artifact with its kind and size', async () => {
    fakeApi((request) =>
      said(request) === 'GET /api/tasks/12/documents'
        ? { body: [doc(), doc({ id: 3, kind: 'lessons', name: 'lessons-learned.md', size: 310 })] }
        : undefined,
    );
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name={null} href={href} />);
    expect((await screen.findByRole('status')).textContent).toBe('Loading artifacts…');
    const travel = await screen.findByRole('link', { name: /travel\.md/ });
    expect(travel.getAttribute('href')).toBe('#/t/12/a/travel.md');
    const lessons = screen.getByRole('link', { name: /lessons-learned\.md/ });
    expect(within(lessons).getByText('Lessons learned')).toBeTruthy();
    expect(within(lessons).getByText('310 B')).toBeTruthy();
  });

  it('says how to get one when there are none', async () => {
    fakeApi(() => ({ body: [] }));
    renderWithApi(<Artifacts owner={{ meetingId: 2 }} name={null} href={href} />);
    expect(await screen.findByText(/No artifacts yet/)).toBeTruthy();
  });

  it('says when they can’t be loaded, and tries again', async () => {
    let fail = true;
    fakeApi(() => (fail ? { status: 500, body: {} } : { body: [doc()] }));
    renderWithApi(<Artifacts owner={{ conversationId: 5 }} name={null} href={href} />);
    expect(await screen.findByText('Couldn’t load the artifacts.')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /travel\.md/ })).toBeTruthy();
  });
});

describe('one artifact', () => {
  const routes = (content: { text: string }) =>
    fakeApi((request) => {
      const what = said(request);
      if (what === 'GET /api/tasks/12/documents') return { body: [doc()] };
      if (what === 'GET /api/documents/1/content') return { body: content.text };
      return undefined;
    });

  it('says when it isn’t there', async () => {
    routes({ text: '' });
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="gone.md" href={href} />);
    expect(await screen.findByText(/not found/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All artifacts' }).getAttribute('href')).toBe(
      '#/t/12/artifacts',
    );
  });

  it('shows the file under its name, with a link to the raw file', async () => {
    routes({ text: '# Travel\n\nA bus leaves at 8:00.\n' });
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />);
    expect(await screen.findByRole('heading', { name: 'Travel' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'travel.md' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Raw' }).getAttribute('href')).toBe(
      '/api/documents/1/content',
    );
  });

  it('says when the file can’t be read', async () => {
    fakeApi((request) =>
      said(request) === 'GET /api/tasks/12/documents'
        ? { body: [doc()] }
        : { status: 500, body: {} },
    );
    renderWithApi(<Artifacts owner={{ taskId: 12 }} name="travel.md" href={href} />);
    expect(await screen.findByText('Couldn’t read travel.md.')).toBeTruthy();
  });
});
