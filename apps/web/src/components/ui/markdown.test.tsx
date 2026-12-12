// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Markdown } from './index.ts';

afterEach(cleanup);

const show = (text: string) => render(<Markdown>{text}</Markdown>).container;

describe('Markdown', () => {
  it('shows raw HTML as the text it is, never as HTML', () => {
    const page = show('Hi <img src=x onerror="alert(1)"> <script>alert(2)</script> <b>bold</b>');
    expect(page.querySelector('img, script, b')).toBeNull();
    expect(page.textContent).toContain('<b>bold</b>');
  });

  it('drops a link to anything but the web, email or the app', () => {
    show('[click](javascript:alert(1)) [mail](mailto:sam@example.com) [web](https://example.com)');
    expect(screen.getByText('click').getAttribute('href')).toBeNull();
    expect(screen.getByRole('link', { name: 'mail' }).getAttribute('href')).toBe(
      'mailto:sam@example.com',
    );
    expect(screen.getByRole('link', { name: 'web' }).getAttribute('href')).toBe(
      'https://example.com',
    );
  });

  it('opens the web apart from the app, safely, and the app’s pages in place', () => {
    show('[web](https://example.com) and #12');
    const web = screen.getByRole('link', { name: 'web' });
    expect(web.getAttribute('target')).toBe('_blank');
    expect(web.getAttribute('rel')).toBe('noopener noreferrer');
    const todo = screen.getByRole('link', { name: '#12' });
    expect(todo.getAttribute('href')).toBe('#/t/12');
    expect(todo.hasAttribute('target')).toBe(false);
  });

  it('links #12 in text, but not in code, in a link, or stuck to a word', () => {
    show('See #12 (#3), `#4`, [#5](https://example.com), issue#6, **PR**#7, **PR** #8.');
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      '#12',
      '#3',
      '#5',
      '#8',
    ]);
    expect(screen.getByRole('link', { name: '#5' }).getAttribute('href')).toBe(
      'https://example.com',
    );
  });

  it('opens only web links in a new tab, not email', () => {
    show('[mail](mailto:sam@example.com)');
    expect(screen.getByRole('link', { name: 'mail' }).hasAttribute('target')).toBe(false);
  });

  it('adds its own classes to react-markdown’s, rather than losing them', () => {
    const page = show('- [x] Done\n\n```ts\nconst a = 1;\n```');
    const item = page.querySelector('li');
    expect(item?.className).toContain('task-list-item');
    expect(item?.className).toContain('my-0.5');
    const code = page.querySelector('pre code');
    expect(code?.className).toContain('language-ts');
    expect(code?.className).toContain('font-mono');
  });

  it('shows an image’s alt text instead of loading it', () => {
    const page = show('![a chart](https://example.com/track.png)');
    expect(page.querySelector('img')).toBeNull();
    expect(page.textContent).toBe('a chart');
  });

  it('reads GitHub’s flavour: tables, task lists, strikethrough and bare links', () => {
    const page = show(
      [
        '| Day | Room |',
        '| --- | --- |',
        '| Tue | 4B |',
        '',
        '- [x] Book the room',
        '- [ ] Send the agenda',
        '',
        '~~Friday~~ and https://example.com',
      ].join('\n'),
    );
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '4B' })).toBeTruthy();
    // Marks, not controls: ticked in the text, not from here.
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getAllByRole('img').map((mark) => mark.getAttribute('aria-label'))).toEqual([
      'Done',
      'To do',
    ]);
    expect(page.querySelector('del')?.textContent).toBe('Friday');
    expect(screen.getByRole('link', { name: 'https://example.com' })).toBeTruthy();
  });

  it('puts its headings under the page’s own', () => {
    render(<Markdown headingStart={4}>{'# Plan\n\n## Rooms'}</Markdown>);
    expect(screen.getByRole('heading', { name: 'Plan' }).tagName).toBe('H4');
    expect(screen.getByRole('heading', { name: 'Rooms' }).tagName).toBe('H5');
  });

  it('keeps code as code', () => {
    const page = show('```\nconst a = <b>1</b>;\n```');
    expect(page.querySelector('pre code')?.textContent).toBe('const a = <b>1</b>;\n');
  });
});
