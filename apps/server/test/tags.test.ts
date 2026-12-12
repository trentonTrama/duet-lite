// Tags: what a conversation is about, checked when they're set and deleted with what they point at.
import { expect, test } from 'vitest';
import { zConversation } from '@duet-lite/contract/zod';
import { deleteTagsOf, tagEvents } from '../src/modules/conversations/tags.service.ts';
import { expectError, seededApi } from './api.ts';

const { db, call } = await seededApi();

const tag = (resource: string, resourceId: number, section = null, quote = null) => ({
  resource,
  resourceId,
  section,
  quote,
});

async function tagged(tags: object[]) {
  return call({ method: 'POST', url: '/api/conversations', payload: { tags } });
}

test('tags each kind of thing, and a passage in a document', async () => {
  const [agenda, item, action, document] = await Promise.all([
    db.agenda.findFirstOrThrow(),
    db.agendaItem.findFirstOrThrow(),
    db.actionItem.findFirstOrThrow(),
    db.document.findFirstOrThrow(),
  ]);
  const tags = [
    tag('project', 3),
    tag('task', 12),
    tag('meeting', 1),
    tag('agenda', agenda.id),
    tag('agenda-item', item.id),
    tag('action-item', action.id),
    { resource: 'document', resourceId: document.id, section: 'Getting there', quote: 'A bus' },
  ];
  const response = await tagged(tags);
  expect(response.statusCode).toBe(201);
  expect(zConversation.parse(response.json()).tags).toEqual(tags);
});

test('keeps each tag once', async () => {
  const response = await tagged([tag('task', 12), tag('task', 12)]);
  expect(zConversation.parse(response.json()).tags).toEqual([tag('task', 12)]);
});

test('refuses a tag on something that isn’t there, or a deleted task', async () => {
  const gone = await db.task.create({ data: { cwd: '/work', deletedAt: new Date() } });
  for (const tags of [[tag('task', 999)], [tag('document', 999)], [tag('task', gone.id)]]) {
    expectError(await tagged(tags), 400, 'bad_request');
  }
  const update = await call({
    method: 'PATCH',
    url: '/api/conversations/5',
    payload: { tags: [tag('meeting', 999)] },
  });
  expectError(update, 400, 'bad_request');
});

test('refuses a section or a quote on anything but a document', async () => {
  const response = await tagged([{ resource: 'task', resourceId: 12, quote: 'A bus' }]);
  expectError(response, 400, 'bad_request');
});

test('deleting what a tag points at deletes the tag, and says which conversations changed', async () => {
  const meeting = await db.meeting.create({ data: { title: 'Venue walk-through' } });
  const response = await call({
    method: 'POST',
    url: '/api/tasks/12/conversations',
    payload: { tags: [tag('meeting', meeting.id), tag('task', 12)] },
  });
  const { id } = zConversation.parse(response.json());

  const changed = await db.$transaction(async (tx) => {
    const ids = await deleteTagsOf(tx, 'meeting', [meeting.id]);
    await tx.meeting.delete({ where: { id: meeting.id } });
    return ids;
  });
  expect(changed).toEqual([{ id, taskId: 12, meetingId: null }]);
  // What it belongs to, so a view of the task hears about it.
  expect(tagEvents(changed)).toEqual([
    {
      type: 'changed',
      change: 'updated',
      resource: 'conversation',
      id,
      taskId: 12,
      meetingId: null,
      conversationId: id,
    },
  ]);
  const after = zConversation.parse(
    (await call({ method: 'GET', url: `/api/conversations/${id}` })).json(),
  );
  expect(after.tags).toEqual([tag('task', 12)]);
});
