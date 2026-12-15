import type { Conversation, Message } from '@duet-lite/contract/types';
import { plural } from './ago.ts';

// Threads read like a forum's: each has a title and how it opens, and so does each reply in it. Agents
// title theirs. The user just writes, so what they wrote first stands in for a title.

/** As long as a title gets before it's cut. */
const TITLE_LENGTH = 80;
/** Text that's more than words: taking it out of the Markdown would lose a link, a list or its looks. */
const MARKDOWN = /[*_`~[\]<>#|\\]|https?:|^\s*(?:[-+]|\d+[.)])\s/;
/** The first sentence, when more follows it. */
const SENTENCE = /^(.+?[.?!])\s+(?=\S)/;

/** Markdown as one line of plain words, for where it can't be drawn. */
export const plainText = (markdown: string) =>
  markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:(?:#{1,6}|>|[-+*]|\d+[.)])\s+)+/gm, '')
    .replace(/[*`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const cut = (text: string) =>
  text.length <= TITLE_LENGTH ? text : `${text.slice(0, TITLE_LENGTH - 1).trimEnd()}…`;

/**
 * A post's title, and what's left to show under it. Without a title of its own, its first line or
 * sentence is taken as one. When that can't be lifted out whole, the body keeps it too.
 */
export function titledPost({ title, body }: Pick<Message, 'title' | 'body'>): {
  title: string;
  body: string;
} {
  if (title !== null) return { title, body };
  const text = body.trim();
  const end = text.indexOf('\n');
  const line = (end === -1 ? text : text.slice(0, end)).trim();
  const sentence = SENTENCE.exec(line)?.[1];
  for (const first of [line, sentence])
    if (first && first.length <= TITLE_LENGTH && !MARKDOWN.test(first))
      return { title: first, body: text.slice(first.length).trim() };
  const plain = plainText(line);
  return { title: cut(SENTENCE.exec(plain)?.[1] ?? plain), body };
}

/** A thread's title and blurb, for a row that lists it. Until it's named, how it opens names it. */
export function threadSummary({ title, blurb }: Pick<Conversation, 'title' | 'blurb'>): {
  title: string;
  blurb: string;
} {
  const post = titledPost({ title, body: blurb ?? '' });
  return { title: post.title || 'New thread', blurb: plainText(post.body) };
}

export const replies = (count: number) =>
  count === 0 ? 'No replies' : plural(count, 'reply', 'replies');
