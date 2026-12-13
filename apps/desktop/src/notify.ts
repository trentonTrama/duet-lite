// macOS notifications when Claude finishes, as today: shown by the app itself from the live events
// (events.ts), so they come with the window closed too, and honour the menu's "Notify me".
import type { Notify } from './settings.ts';

/** As much of a run, from its `run` event, as a notification needs. */
interface Run {
  id: number;
  kind: string;
  status: string;
  error: string | null;
  taskId: number | null;
  meetingId: number | null;
  conversationId: number | null;
  scheduleId: number | null;
}

export interface Note {
  title: string;
  subtitle: string;
  body: string;
  /** The page it's about; no notification while you're looking at it. */
  place: string;
  /** Where clicking it goes: Claude's answer. */
  hash: string;
}

export interface NotifierOptions {
  /** The backend, whose reads need no token. */
  url: string;
  notify(): Notify;
  /** Whether the window is in front, showing `place`. */
  lookingAt(place: string): boolean;
  show(note: Note): void;
}

// Runs that answer you, when they end. Checking a plan and compacting are duet-lite's own work.
const quietKinds = new Set(['plan-check', 'compact']);
const ended = new Set(['done', 'failed']);

const isRun = (value: unknown): value is Run =>
  typeof (value as { id?: unknown } | null)?.id === 'number' &&
  typeof (value as { status?: unknown }).status === 'string';

/** Markdown as one plain line, short enough for a notification, as today's `plainSnippet`. */
export function plainSnippet(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*([-*+]|\d+[.)]|#+|>)\s+/gm, '')
    .replace(/[*_`|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/**
 * Returns what to do with each `run` event's data: once a run that answers you is done or failed,
 * show one notification for it, unless "Notify me" says not to or you're already looking.
 */
export function notifier(options: NotifierOptions): (data: string) => void {
  // A run is reported many times; each one finishes once.
  const shown = new Set<number>();
  return (data) => {
    let parsed: unknown;
    try {
      parsed = (JSON.parse(data) as { run?: unknown } | null)?.run;
    } catch {
      return;
    }
    if (!isRun(parsed) || !ended.has(parsed.status) || quietKinds.has(parsed.kind)) return;
    const run = parsed;
    const notify = options.notify();
    if (notify === 'off' || (notify === 'scheduled' && run.scheduleId === null)) return;
    if (shown.has(run.id)) return;
    shown.add(run.id);
    void describe(options.url, run).then((note) => {
      if (!options.lookingAt(note.place)) options.show(note);
    });
  };
}

// The backend's answer at `path`, or null if it can't say: a notification with less is still worth it.
async function read<T>(url: string, path: string): Promise<T | null> {
  try {
    const response = await fetch(`${url}${path}`, { headers: { accept: 'application/json' } });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

type Titled = { title?: string } | null;

/** Today's wording: what happened and where, with the start of what Claude wrote. */
async function describe(url: string, run: Run): Promise<Note> {
  const [task, schedule, meeting, conversation, messages] = await Promise.all([
    run.taskId === null ? null : read<Titled>(url, `/api/tasks/${String(run.taskId)}`),
    run.scheduleId === null ? null : read<Titled>(url, `/api/schedules/${String(run.scheduleId)}`),
    run.meetingId === null ? null : read<Titled>(url, `/api/meetings/${String(run.meetingId)}`),
    run.conversationId === null
      ? null
      : read<Titled>(url, `/api/conversations/${String(run.conversationId)}`),
    run.conversationId === null
      ? null
      : read<{ runId?: unknown; body?: unknown }[]>(
          url,
          `/api/conversations/${String(run.conversationId)}/messages`,
        ),
  ]);
  const failed = run.status === 'failed';
  const reply = Array.isArray(messages)
    ? messages.findLast((message) => message.runId === run.id)
    : undefined;
  const text = typeof reply?.body === 'string' ? plainSnippet(reply.body) : '';
  const body = text || (failed && run.error ? plainSnippet(run.error) : '(no text)');

  const taskTitle = task?.title ?? '';
  const id = run.taskId === null ? '' : `#${String(run.taskId)}`;
  const where =
    run.taskId !== null
      ? { place: `#/t/${String(run.taskId)}`, name: taskTitle }
      : run.meetingId !== null
        ? { place: `#/c/${String(run.meetingId)}`, name: meeting?.title ?? '' }
        : run.conversationId !== null
          ? {
              place: `#/conversations/${String(run.conversationId)}`,
              name: conversation?.title ?? '',
            }
          : // A schedule's run that failed before it could make its TODO; otherwise the TODOs.
            { place: run.scheduleId === null ? '#/' : `#/s/${String(run.scheduleId)}`, name: '' };
  // On a TODO, its conversation; anywhere else the page already shows it.
  const hash =
    run.taskId !== null && run.conversationId !== null
      ? `${where.place}/c/${String(run.conversationId)}`
      : where.place;

  if (run.scheduleId !== null) {
    const name = schedule?.title ?? (taskTitle || 'a schedule');
    return {
      title: `Scheduled run ${failed ? 'failed' : 'finished'}: ${name}`,
      subtitle: [id, where.name].filter(Boolean).join(' '),
      body,
      place: where.place,
      hash,
    };
  }
  return {
    title: [failed ? 'Claude hit an error' : 'Claude replied', id].filter(Boolean).join(' · '),
    subtitle: where.name,
    body,
    place: where.place,
    hash,
  };
}
