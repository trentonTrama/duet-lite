import type { MemoryState } from '@duet-lite/design-system';
import type { Memory, MemoryKind } from '@duet-lite/contract/types';

// Today's kinds, in today's order, without their emoji.
export const kindLabel = {
  person: 'Person',
  preference: 'Preference',
  fact: 'Fact',
  process: 'Process',
  lesson: 'Lesson',
} satisfies Record<MemoryKind, string>;

export const kindPlural = {
  person: 'People',
  preference: 'Preferences',
  fact: 'Facts',
  process: 'Processes',
  lesson: 'Lessons',
} satisfies Record<MemoryKind, string>;

export const kinds = Object.keys(kindLabel) as MemoryKind[];

/** What a list marks it with, if anything. */
export const memoryState = (memory: Memory): MemoryState | null =>
  memory.status === 'archived' ? 'archived' : memory.isReviewed ? null : 'new';

/** Waiting for review: saved or changed by Claude, not looked at, and still sent. */
export const toReview = (memories: Memory[]) =>
  memories.filter((memory) => !memory.isReviewed && memory.status === 'active');

export type MemoryFilter = 'all' | 'review' | 'archived' | MemoryKind;

/**
 * Today's list: the filter, every word of the search in the title or text, then pinned first,
 * the ones to review next, and the most recently updated first.
 */
export function filterMemories(memories: Memory[], filter: MemoryFilter, search: string) {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return memories
    .filter(
      (memory) =>
        (filter === 'archived' ? memory.status === 'archived' : memory.status === 'active') &&
        (filter === 'all' ||
          filter === 'archived' ||
          (filter === 'review' ? !memory.isReviewed : memory.kind === filter)) &&
        words.every((word) => `${memory.title} ${memory.body}`.toLowerCase().includes(word)),
    )
    .sort(
      (a, b) =>
        Number(b.isPinned) - Number(a.isPinned) ||
        Number(a.isReviewed) - Number(b.isReviewed) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
}
