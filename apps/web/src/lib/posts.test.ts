import { describe, expect, it } from 'vitest';
import { plainText, replies, threadSummary, titledPost } from './posts.ts';

const post = (body: string, title: string | null = null) => titledPost({ title, body });

describe('a post’s title', () => {
  it('is its own when it has one', () => {
    expect(post('Both deliver by Friday.', 'Two printers')).toEqual({
      title: 'Two printers',
      body: 'Both deliver by Friday.',
    });
  });

  it('is its first line, or first sentence when that’s long, and isn’t said twice', () => {
    expect(post('Yes. Go with Tuesday.')).toEqual({ title: 'Yes. Go with Tuesday.', body: '' });
    expect(post('Go with Tuesday\n\nThe bus is cheaper.')).toEqual({
      title: 'Go with Tuesday',
      body: 'The bus is cheaper.',
    });
    expect(
      post('Go with Tuesday. The bus is cheaper then, and the driver knows the road by the lake.'),
    ).toEqual({
      title: 'Go with Tuesday.',
      body: 'The bus is cheaper then, and the driver knows the road by the lake.',
    });
  });

  it('leaves the body whole when a link or a list would be lost', () => {
    const link = 'See [the list](https://example.com) first.';
    expect(post(link)).toEqual({ title: 'See the list first.', body: link });
    const list = '- Lake house\n- Barn';
    expect(post(list)).toEqual({ title: 'Lake house', body: list });
  });

  it('is cut when it’s one long sentence', () => {
    const { title, body } = post('venue '.repeat(40));
    expect(title).toMatch(/^venue .*…$/);
    expect(title.length).toBeLessThanOrEqual(80);
    expect(body).toContain('venue');
  });
});

describe('a thread in a list', () => {
  it('has its title and a plain blurb, and is named by how it opens until it has one', () => {
    expect(threadSummary({ title: 'Dates', blurb: '**Friday** works.' })).toEqual({
      title: 'Dates',
      blurb: 'Friday works.',
    });
    expect(threadSummary({ title: null, blurb: 'Which day?' })).toEqual({
      title: 'Which day?',
      blurb: '',
    });
    expect(threadSummary({ title: null, blurb: null })).toEqual({ title: 'New thread', blurb: '' });
  });

  it('says how many replies it has', () => {
    expect([0, 1, 4].map(replies)).toEqual(['No replies', '1 reply', '4 replies']);
    expect(plainText('> # One\n> `two`')).toBe('One two');
  });
});
