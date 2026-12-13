// Deleting something a conversation is tagged with deletes the tag, and tells the app the conversation changed. A
// tag names what it points at by kind and id, so nothing in the database does this on its own.
import { expect, test } from 'vitest';
import type { TaggedResource } from '@duet-lite/contract/types';
import { zDocument } from '@duet-lite/contract/zod';
import { seededApi } from './api.ts';

const { db, events, call } = await seededApi();
const at = new Date('2027-03-01T15:00:00Z');
let files = 0;

/** A standalone conversation tagged with these, and one about something else, which must keep its tag. */
async function taggedWith(...tags: { resource: TaggedResource; resourceId: number }[]) {
  const other = await db.project.create({ data: { key: `KEEP${String(++files)}`, title: 'Kept' } });
  const conversation = await db.conversation.create({
    data: { tags: { create: [...tags, { resource: 'project', resourceId: other.id }] } },
  });
  return conversation.id;
}

async function tagsOn(conversationId: number) {
  const tags = await db.conversationTag.findMany({ where: { conversationId } });
  return tags.map(({ resource }) => resource);
}

async function document(owner: { taskId?: number; meetingId?: number; conversationId?: number }) {
  return db.document.create({
    data: { ...owner, name: 'notes.md', path: `test/tags-on-delete-${String(++files)}.md` },
  });
}

/** Deletes it through the API, and checks the tags went and the app heard about the conversation. */
async function expectCleared(url: string, conversationId: number) {
  events.take();
  const response = await call({ method: 'DELETE', url });
  expect(response.statusCode).toBe(204);
  expect(await tagsOn(conversationId)).toEqual(['project']);
  const updated = events
    .take()
    .flatMap((event) =>
      event.type === 'changed' && event.resource === 'conversation' && event.change === 'updated'
        ? [event.id]
        : [],
    );
  expect(updated).toEqual([conversationId]);
}

test('deleting a project deletes its tags', async () => {
  const project = await db.project.create({ data: { key: 'GONE', title: 'Garden shed' } });
  const conversation = await taggedWith({ resource: 'project', resourceId: project.id });
  await db.conversationTag.deleteMany({
    where: { conversationId: conversation, resourceId: { not: project.id } },
  });
  events.take();
  expect((await call({ method: 'DELETE', url: `/api/projects/${project.id}` })).statusCode).toBe(
    204,
  );
  expect(await tagsOn(conversation)).toEqual([]);
  expect(events.take()).toContainEqual(
    expect.objectContaining({ resource: 'conversation', change: 'updated', id: conversation }),
  );
});

test('deleting a task deletes the tags on it and on its documents', async () => {
  const task = await db.task.create({ data: { cwd: '/work' } });
  const file = await document({ taskId: task.id });
  const conversation = await taggedWith(
    { resource: 'task', resourceId: task.id },
    { resource: 'document', resourceId: file.id },
  );
  await expectCleared(`/api/tasks/${task.id}`, conversation);
});

test('deleting a meeting deletes the tags on it and on everything that goes with it', async () => {
  const meeting = await db.meeting.create({ data: { title: 'Bake sale planning', startsAt: at } });
  const agenda = await db.agenda.create({ data: { meetingId: meeting.id } });
  const item = await db.agendaItem.create({ data: { agendaId: agenda.id, title: 'Prices' } });
  const action = await db.actionItem.create({ data: { agendaId: agenda.id, title: 'Buy flour' } });
  const own = await db.conversation.create({ data: { meetingId: meeting.id } });
  const files = [
    await document({ meetingId: meeting.id }),
    await document({ conversationId: own.id }),
  ];
  const conversation = await taggedWith(
    { resource: 'meeting', resourceId: meeting.id },
    { resource: 'agenda', resourceId: agenda.id },
    { resource: 'agenda-item', resourceId: item.id },
    { resource: 'action-item', resourceId: action.id },
    ...files.map((file) => ({ resource: 'document' as const, resourceId: file.id })),
  );
  // The meeting's own conversation goes too: it gets no `updated` event, even though it was tagged.
  await db.conversationTag.create({
    data: { conversationId: own.id, resource: 'meeting', resourceId: meeting.id },
  });
  await expectCleared(`/api/meetings/${meeting.id}`, conversation);
});

test('deleting an agenda deletes the tags on it and its items', async () => {
  const meeting = await db.meeting.create({ data: { title: 'Choir rehearsal', startsAt: at } });
  const agenda = await db.agenda.create({ data: { meetingId: meeting.id } });
  const item = await db.agendaItem.create({ data: { agendaId: agenda.id, title: 'Warm-up' } });
  const conversation = await taggedWith(
    { resource: 'agenda', resourceId: agenda.id },
    { resource: 'agenda-item', resourceId: item.id },
  );
  await expectCleared(`/api/agendas/${agenda.id}`, conversation);
});

test('deleting an agenda item or an action item deletes its tags', async () => {
  const meeting = await db.meeting.create({ data: { title: 'Book club', startsAt: at } });
  const agenda = await db.agenda.create({ data: { meetingId: meeting.id } });
  const item = await db.agendaItem.create({ data: { agendaId: agenda.id, title: 'Chapter 3' } });
  const action = await db.actionItem.create({
    data: { agendaId: agenda.id, title: 'Pick a book' },
  });

  const onItem = await taggedWith({ resource: 'agenda-item', resourceId: item.id });
  await expectCleared(`/api/agenda-items/${item.id}`, onItem);
  const onAction = await taggedWith({ resource: 'action-item', resourceId: action.id });
  await expectCleared(`/api/action-items/${action.id}`, onAction);
});

test('deleting a document deletes its tags', async () => {
  const task = await db.task.create({ data: { cwd: '/work' } });
  const added = await call({
    method: 'POST',
    url: `/api/tasks/${task.id}/documents`,
    payload: { name: 'packing-list.md', content: 'Tent, stove' },
  });
  const file = zDocument.parse(added.json());
  const conversation = await taggedWith({ resource: 'document', resourceId: file.id });
  await expectCleared(`/api/documents/${file.id}`, conversation);
});

test('deleting a conversation deletes the tags on its documents', async () => {
  const own = await db.conversation.create({ data: {} });
  const file = await document({ conversationId: own.id });
  const conversation = await taggedWith({ resource: 'document', resourceId: file.id });
  await expectCleared(`/api/conversations/${own.id}`, conversation);
});
