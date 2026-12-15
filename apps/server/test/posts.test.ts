// Posts: how an agent's message gets its title, and what a list says about a thread without opening it.
import { expect, test } from 'vitest';
import { postsOf, titledPost } from '../src/modules/conversations/posts.ts';
import { seededApi } from './api.ts';

const { db } = await seededApi();

test('a heading on the first line is the title', () => {
  expect(titledPost('## Three `venues` fit\r\n\r\nThe lake house is free.')).toEqual({
    title: 'Three venues fit',
    body: 'The lake house is free.',
  });
});

test.each([
  ['nothing on top', 'The lake house is free.'],
  ['a heading further down', 'Found some.\n\n# Venues\nThe lake house.'],
  ['only a heading', '# Done\n'],
  ['a TODO’s number', '#12 is done.\nNext is #13.'],
  ['a link the title would lose', '# See [the list](https://example.com)\nThree venues.'],
  ['a heading too long for a title', `# ${'venue '.repeat(30)}\nThe lake house.`],
])('%s leaves the message as it is', (_, text) => {
  expect(titledPost(text)).toEqual({ title: null, body: text });
});

test('counts what people and agents wrote after the opening post, not duet-lite’s own lines', async () => {
  const { id } = await db.conversation.create({ data: {} });
  const add = (kind: string, body: string) =>
    db.message.create({ data: { conversationId: id, author: 'user', kind, body } });
  await add('status', 'Started a fresh session');
  expect(await postsOf(db, [id])).toEqual(new Map());
  await add('message', 'Where do we meet?');
  await add('error', 'Claude couldn’t start.');
  await add('note', 'Near the station.');
  await add('wrap-up', 'We met at the lake.');
  expect((await postsOf(db, [id, 5])).get(id)).toEqual({
    opening: 'Where do we meet?',
    replyCount: 2,
  });
});
