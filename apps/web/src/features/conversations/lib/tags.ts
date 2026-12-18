import type { ConversationTag } from '@duet-lite/contract/types';

// On screen a task is a TODO and a document an artifact (issue #14).
export const tagKind: Record<ConversationTag['resource'], string> = {
  project: 'Project',
  task: 'TODO',
  meeting: 'Meeting',
  agenda: 'Agenda',
  'agenda-item': 'Agenda item',
  'action-item': 'Action item',
  document: 'Artifact',
  person: 'Person',
};

/** What a tag says: its kind, then its name if it has one, else its number. */
export function tagLabel(tag: ConversationTag, name?: string) {
  const what = name ?? `#${String(tag.resourceId)}`;
  return `${tagKind[tag.resource]}: ${what}${tag.section ? ` · ${tag.section}` : ''}`;
}

/** The same thing, whatever else differs, so a tag isn't added twice. */
export const sameTag = (a: ConversationTag, b: Pick<ConversationTag, 'resource' | 'resourceId'>) =>
  a.resource === b.resource && a.resourceId === b.resourceId;
