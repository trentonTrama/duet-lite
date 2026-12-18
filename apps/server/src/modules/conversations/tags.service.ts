// What a conversation is about: a project, task, meeting, agenda, agenda item, action item, document or person,
// or a passage in a document. A tag lets the agents read it, never change it, and never moves the conversation.
import type { ChangedEvent, ConversationTagInput, TaggedResource } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed } from '../../http/events.ts';
import type { TagRow } from './conversations.repository.ts';
import { deleteTags, tagsRepository, type Client, type Retagged } from './tags.repository.ts';

/**
 * The tags to store: each once, pointing at something that exists, and with a section or quote only for a
 * document. Throws a 400 naming the ones that aren't.
 */
export async function checkTags(db: Database, tags: ConversationTagInput[]): Promise<TagRow[]> {
  const rows = new Map<string, TagRow>();
  for (const { resource, resourceId, section, quote } of tags) {
    const row = { resource, resourceId, section: section ?? null, quote: quote ?? null };
    if (resource !== 'document' && (row.section !== null || row.quote !== null)) {
      throw new ApiError(400, 'bad_request', 'Only a document has sections and passages to tag.', {
        tag: row,
      });
    }
    rows.set(JSON.stringify(row), row);
  }

  const repo = tagsRepository(db);
  const missing: TagRow[] = [];
  const byResource = Map.groupBy(rows.values(), ({ resource }) => resource as TaggedResource);
  for (const [resource, group] of byResource) {
    const found = await repo.existing(resource, [...new Set(group.map((tag) => tag.resourceId))]);
    missing.push(...group.filter(({ resourceId }) => !found.has(resourceId)));
  }
  if (missing.length > 0) {
    throw new ApiError(400, 'bad_request', 'Some of those tags point at nothing.', { missing });
  }
  return [...rows.values()];
}

/**
 * For the module that deletes something taggable: deletes its tags too, since a tag can't be a foreign key.
 * Call it inside the delete's transaction, and send what `tagEvents` makes for the result after it's saved.
 */
export function deleteTagsOf(
  client: Client,
  resource: TaggedResource,
  ids: number[],
): Promise<Retagged[]> {
  return deleteTags(client, resource, ids);
}

/** What a delete takes with it, by kind, for `deleteAllTagsOf`. */
export type TaggedByKind = Partial<Record<TaggedResource, number[]>>;

/**
 * `deleteTagsOf` for a delete that takes several kinds of thing with it, such as a meeting with its agenda. Each
 * conversation is named once, and none in `deleted`: those are going too, and get their own `deleted` event.
 */
export async function deleteAllTagsOf(
  client: Client,
  tagged: TaggedByKind,
  deleted: number[] = [],
): Promise<Retagged[]> {
  const retagged = new Map<number, Retagged>();
  for (const [resource, ids] of Object.entries(tagged)) {
    if (ids.length === 0) continue;
    for (const conversation of await deleteTagsOf(client, resource as TaggedResource, ids)) {
      retagged.set(conversation.id, conversation);
    }
  }
  for (const id of deleted) retagged.delete(id);
  return [...retagged.values()].sort((a, b) => a.id - b.id);
}

/** `updated` events for the conversations whose tags `deleteTagsOf` removed. */
export function tagEvents(conversations: Retagged[]): ChangedEvent[] {
  return conversations.map(({ id, taskId, meetingId }) =>
    changed({
      change: 'updated',
      resource: 'conversation',
      id,
      taskId,
      meetingId,
      conversationId: id,
    }),
  );
}
