import type { Conversation, Run } from '@duet-lite/contract/types';
import { describe, expect, it } from 'vitest';
import { stageOf } from './meeting/stages.ts';

const meeting = { endsAt: '2026-12-08T16:00:00Z' };
const before = '2026-12-07T09:00:00Z';
const after = '2026-12-08T17:00:00Z';
const about = (resource: string | null, createdAt = after) =>
  ({
    id: 4,
    tags: resource ? [{ resource, resourceId: 2, section: null, quote: null }] : [],
    createdAt,
  }) as unknown as Conversation;
const ran = (...kinds: Run['kind'][]) => kinds.map((kind) => ({ conversationId: 4, kind }));

describe('what a meeting’s conversation is about', () => {
  it('goes by what Claude did in it', () => {
    expect(stageOf(about(null), ran('agenda'), meeting)).toBe('Agenda and prep');
    expect(stageOf(about(null), ran('reply', 'prep'), meeting)).toBe('Agenda and prep');
    expect(stageOf(about(null), ran('summary'), meeting)).toBe('Summary');
    // From before each stage had its own.
    expect(stageOf(about(null), ran('agenda', 'prep', 'summary'), meeting)).toBe('Summary');
  });

  it('or else by what it’s tagged with', () => {
    expect(stageOf(about('action-item'), ran('reply'), meeting)).toBe('Action items');
    // A comment on the agenda plans the meeting before it, and says what came of it after.
    expect(stageOf(about('agenda-item', before), [], meeting)).toBe('Agenda and prep');
    expect(stageOf(about('agenda', before), [], meeting)).toBe('Agenda and prep');
    expect(stageOf(about('agenda-item'), [], meeting)).toBe('Summary');
  });

  it('and is a question if neither says, or if only another conversation’s run did', () => {
    expect(stageOf(about(null), ran('reply'), meeting)).toBe('Questions');
    expect(stageOf(about(null), [{ conversationId: 5, kind: 'summary' }], meeting)).toBe(
      'Questions',
    );
  });
});
