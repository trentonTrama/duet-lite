// Reading what a calendar-sync run replied (prompts/meeting/sync.md) into a CalendarReading. Claude's reply is
// untrusted text, so everything is checked and cut to size, as the old app's cleanEvent and cleanRecording did.
import type { Attendee } from '@duet-lite/contract/types';
import type { CalendarEvent, CalendarReading, CalendarRecording } from './calendar.ts';

/** How long an event or recording with no usable end is taken to last. */
const DEFAULT_LENGTH_MS = 30 * 60 * 1000;
const MAX_ITEMS = 1000;
const MAX_PEOPLE = 200;

type Raw = Record<string, unknown>;

/** Throws if there's no JSON object in the reply: then nothing was read. */
export function readCalendarReply(text: string, projectIds: Map<string, number>): CalendarReading {
  const data = jsonIn(text);
  return {
    events: listOrNull(data.calendar)?.flatMap((raw) => eventOf(raw, projectIds) ?? []) ?? null,
    recordings: listOrNull(data.recordings)?.flatMap((raw) => recordingOf(raw) ?? []) ?? null,
    notes: textOr(data.notes, 300),
  };
}

function jsonIn(text: string): Raw {
  // Claude sometimes fences it, or says a word first, despite being asked not to.
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Claude’s reply had no calendar in it.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('Claude’s reply had no calendar in it.');
  }
  if (!isObject(parsed)) throw new Error('Claude’s reply had no calendar in it.');
  return parsed;
}

/** `null` stays null: that source couldn't be read, which isn't the same as finding nothing in it. */
function listOrNull(value: unknown): Raw[] | null {
  if (!Array.isArray(value)) return null;
  return value.slice(0, MAX_ITEMS).filter(isObject);
}

function eventOf(raw: Raw, projectIds: Map<string, number>): CalendarEvent | null {
  const id = textOr(raw.id, 300);
  const startsAt = dateOf(raw.start);
  if (!id || !startsAt) return null;
  const project = textOr(raw.project, 40)?.toUpperCase();
  return {
    id,
    title: textOr(raw.title, 300) ?? '(no title)',
    startsAt,
    endsAt: endOf(startsAt, raw.end),
    isAllDay: raw.allDay === true,
    seriesId: textOr(raw.seriesId, 300),
    organizer: textOr(raw.organizer, 200),
    location: textOr(raw.location, 300),
    joinUrl: textOr(raw.joinUrl, 500),
    description: textOr(raw.description, 4000),
    attendees: peopleOf(raw.attendees),
    suggestedProjectId: project ? (projectIds.get(project) ?? null) : null,
  };
}

function recordingOf(raw: Raw): CalendarRecording | null {
  const startsAt = dateOf(raw.start);
  if (!textOr(raw.id, 300) || !startsAt) return null;
  return {
    source: textOr(raw.source, 40) ?? 'recorder',
    title: textOr(raw.title, 300) ?? '',
    startsAt,
    endsAt: endOf(startsAt, raw.end),
    meetingNumber: textOr(raw.meetingId, 40)?.replace(/\s/g, '') || null,
    hasTranscript: typeof raw.hasTranscript === 'boolean' ? raw.hasTranscript : null,
    url: textOr(raw.url, 500),
    attendees: peopleOf(raw.attendees),
  };
}

function peopleOf(value: unknown): Attendee[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_PEOPLE).flatMap((person: unknown): Attendee[] => {
    if (typeof person === 'string') {
      const name = textOr(person, 120);
      return name ? [{ name, email: null, isSelf: false, response: null }] : [];
    }
    if (!isObject(person)) return [];
    const name = textOr(person.name, 120);
    const email = textOr(person.email, 200);
    if (!name && !email) return [];
    return [{ name, email, isSelf: person.self === true, response: textOr(person.response, 20) }];
  });
}

function endOf(startsAt: Date, value: unknown): Date {
  const end = dateOf(value);
  return end && end >= startsAt ? end : new Date(startsAt.getTime() + DEFAULT_LENGTH_MS);
}

function dateOf(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time);
}

function textOr(value: unknown, length: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  return String(value).trim().slice(0, length) || null;
}

const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
