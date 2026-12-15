// Posts: what a list says about a thread without opening it.
import { expect, test } from 'vitest';
import { postsOf } from '../src/modules/conversations/posts.ts';
import { seededApi } from './api.ts';

const { db } = await seededApi();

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
