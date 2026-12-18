import type { ActionItem, Attendee, Person } from '@duet-lite/contract/types';

/**
 * One person's action items. `name` is null for the items nobody owns; `personId` is their page
 * in People, when they have one.
 */
export type OwnerGroup = {
  key: string;
  name: string | null;
  isMe: boolean;
  personId: number | null;
  items: ActionItem[];
};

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

/** The person an attendee is: by email, as the server matches them, or by name if they have none. */
export function personOf(attendee: Attendee, people: Person[]): Person | undefined {
  const email = attendee.email && plain(attendee.email);
  if (email) return people.find((p) => p.email === email);
  const name = attendee.name && plain(attendee.name);
  return name ? people.find((p) => plain(p.name) === name) : undefined;
}

/**
 * Action items by who owns them: the user's first, then other people by name, then nobody's. The
 * person the server found for an item wins; otherwise its owner is matched to an attendee.
 */
export function byOwner(
  items: ActionItem[],
  attendees: Attendee[],
  people: Person[] = [],
): OwnerGroup[] {
  const groups = new Map<string, OwnerGroup>();
  for (const item of items) {
    const owner = item.owner?.trim() ?? '';
    const attendee = attendeeOf(owner, attendees);
    const isMe = ME.has(plain(owner)) || attendee?.isSelf === true;
    const person =
      (item.personId != null ? people.find((p) => p.id === item.personId) : undefined) ??
      (attendee && !isMe ? personOf(attendee, people) : undefined);
    const name = person?.name ?? attendee?.name ?? (owner || null);
    const key = isMe
      ? 'me'
      : person
        ? `person:${String(person.id)}`
        : name === null
          ? 'nobody'
          : `owner:${plain(name)}`;
    const group = groups.get(key) ?? {
      key,
      name,
      isMe,
      personId: isMe ? null : (person?.id ?? null),
      items: [],
    };
    group.items.push(item);
    groups.set(key, group);
  }
  const rank = (group: OwnerGroup) => (group.isMe ? 0 : group.name === null ? 2 : 1);
  return [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || (a.name ?? '').localeCompare(b.name ?? ''),
  );
}
