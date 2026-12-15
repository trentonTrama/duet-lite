import type { ActionItem, Attendee } from '@duet-lite/contract/types';

/** One person's action items. `name` is null for the items nobody owns. */
export type OwnerGroup = { key: string; name: string | null; isMe: boolean; items: ActionItem[] };

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const ME = new Set(['me', 'myself', 'i']);

/**
 * The attendee an owner's name stands for. An owner is free text, so "Sam", "Sam Ortiz" and
 * "sam@example.com" may be one person; a first name counts only when one attendee has it.
 */
function attendeeOf(owner: string, attendees: Attendee[]): Attendee | undefined {
  const name = plain(owner);
  const exact = attendees.find(
    (a) => (a.name && plain(a.name) === name) || (a.email && plain(a.email) === name),
  );
  if (exact) return exact;
  const first = attendees.filter((a) => a.name && plain(a.name).split(' ')[0] === name);
  return first.length === 1 ? first[0] : undefined;
}

/** Action items by who owns them: the user's first, then other people by name, then nobody's. */
export function byOwner(items: ActionItem[], attendees: Attendee[]): OwnerGroup[] {
  const groups = new Map<string, OwnerGroup>();
  for (const item of items) {
    const owner = item.owner?.trim() ?? '';
    const attendee = attendeeOf(owner, attendees);
    const isMe = ME.has(plain(owner)) || attendee?.isSelf === true;
    const name = attendee?.name ?? (owner || null);
    const key = isMe ? 'me' : name === null ? 'nobody' : `owner:${plain(name)}`;
    const group = groups.get(key) ?? { key, name, isMe, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  const rank = (group: OwnerGroup) => (group.isMe ? 0 : group.name === null ? 2 : 1);
  return [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || (a.name ?? '').localeCompare(b.name ?? ''),
  );
}
