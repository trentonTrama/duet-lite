import { calendarSearch, type CalendarSearch } from '../useCalendar.ts';

/** The meeting page's tabs, as they're named in the address. */
const MEETING_TABS = [
  'agenda',
  'prep',
  'summary',
  'transcript',
  'action-items',
  'conversations',
  'artifacts',
] as const;
export type MeetingTab = (typeof MEETING_TABS)[number];

/**
 * The tabs a meeting has, in order; the first opens by default. Once it's over, its conversations
 * have one, and if it's summarized it leads with what came out of it: the summary, then the action
 * items.
 */
export function meetingTabs(
  kinds: readonly ('prep' | 'summary' | 'transcript')[],
  isOver: boolean,
): [MeetingTab, ...MeetingTab[]] {
  if (!isOver) return ['agenda', ...kinds, 'action-items', 'artifacts'];
  if (!kinds.includes('summary')) {
    return ['agenda', ...kinds, 'action-items', 'conversations', 'artifacts'];
  }
  const rest = kinds.filter((kind) => kind !== 'summary');
  return ['summary', 'action-items', 'agenda', ...rest, 'conversations', 'artifacts'];
}

/**
 * A meeting's address: the calendar's week or filter, so the sidebar's list stays put, plus the
 * open tab and the artifact or thread in it, so they can be shared and survive a reload:
 * `#/c/7?tab=artifacts&a=notes.md`, `#/c/7?tab=conversations&thread=4`.
 */
export type MeetingSearch = CalendarSearch & { tab?: MeetingTab; a?: string; thread?: number };

export function meetingSearch(search: Record<string, unknown>): MeetingSearch {
  const tab = MEETING_TABS.find((t) => t === search['tab']);
  // The router reads `a=2024` as a number and `a=true` as a boolean: a name is still a name.
  const raw = search['a'];
  const name = ['string', 'number', 'boolean'].includes(typeof raw) ? String(raw) : '';
  const thread = search['thread'];
  return {
    ...calendarSearch(search),
    ...(tab && { tab }),
    ...(tab === 'artifacts' && name && { a: name }),
    ...(tab === 'conversations' && Number.isInteger(thread) && { thread: thread as number }),
  };
}

/** The address of one of the meeting's artifacts, or of their list for null. */
export function artifactHref(
  meetingId: number,
  search: CalendarSearch,
  name: string | null,
): string {
  const query = new URLSearchParams();
  if (search.w) query.set('w', search.w);
  if (search.project) query.set('project', String(search.project));
  if (search.series) query.set('series', String(search.series));
  query.set('tab', 'artifacts');
  if (name !== null) query.set('a', name);
  // `%20`, not `+`, for a space: the router reads a `+` as itself. A name's own `+` is `%2B`.
  return `#/c/${String(meetingId)}?${query.toString().replaceAll('+', '%20')}`;
}
