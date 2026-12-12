import type { Meeting } from '@duet-lite/contract/types';
import { fromNow } from '../dates.ts';

/** Where a meeting stands: still to come, going on now, or over. What the page offers follows it. */
export type Phase = 'before' | 'during' | 'after';

export function phase(meeting: Meeting, now = new Date()): Phase {
  if (now.getTime() < Date.parse(meeting.startsAt)) return 'before';
  if (now.getTime() < Date.parse(meeting.endsAt)) return 'during';
  return 'after';
}

/** Today's words for it: `in 2 hours`, `happening now`, `ended 3 days ago`. */
export function relative(meeting: Meeting, now = new Date()): string {
  const at = phase(meeting, now);
  if (at === 'before') return fromNow(new Date(meeting.startsAt), now);
  if (at === 'during') return 'happening now';
  return `ended ${fromNow(new Date(meeting.endsAt), now)}`;
}
