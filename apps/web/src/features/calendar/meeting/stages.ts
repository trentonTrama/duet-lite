import type { Conversation, Meeting, Run } from '@duet-lite/contract/types';

/** What a meeting's conversations are grouped under, in the order a meeting goes. */
export const STAGES = ['Agenda and prep', 'Summary', 'Action items', 'Questions'] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Which part of the meeting a conversation is about. Claude's work goes by what its runs there did; the rest by what
 * it's tagged with. One from before each stage had its own holds several: it goes with the latest, the summary.
 */
export function stageOf(
  conversation: Conversation,
  runs: readonly Pick<Run, 'conversationId' | 'kind'>[],
  meeting: Pick<Meeting, 'endsAt'>,
): Stage {
  const did = (kinds: readonly Run['kind'][]) =>
    runs.some((run) => run.conversationId === conversation.id && kinds.includes(run.kind));
  const isAbout = (resources: readonly string[]) =>
    conversation.tags.some((tag) => resources.includes(tag.resource));
  if (did(['summary'])) return 'Summary';
  if (did(['agenda', 'prep'])) return 'Agenda and prep';
  if (isAbout(['action-item'])) return 'Action items';
  // Once the meeting is over, a comment on the agenda says what came of it.
  if (isAbout(['agenda', 'agenda-item']))
    return Date.parse(conversation.createdAt) < Date.parse(meeting.endsAt)
      ? 'Agenda and prep'
      : 'Summary';
  return 'Questions';
}
