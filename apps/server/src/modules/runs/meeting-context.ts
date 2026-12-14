// What every run on a meeting works with: the meeting as Claude reads it (meeting-prompts.ts's MeetingInfo), where
// its documents are, and its system prompt. The wording is in prompts/meeting/.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import * as prompts from '../../runner/meeting-prompts.ts';
import { render } from '../../runner/prompts.ts';
import { userInstructions } from '../../runner/user-instructions.ts';

/** How many earlier meetings in a series a brief tells of, and how much of each one's summary: as the old app. */
const HISTORY_SHOWN = 3;
const HISTORY_SUMMARY_LENGTH = 2500;
/** As much of a project's brief as a task's run gets. */
const BRIEF_LENGTH = 6000;
/** A meeting with no end: the length an agenda is planned for. */
const DEFAULT_MINUTES = 30;

/**
 * The clean-transcript skill that comes with duet-lite: a summary run reads it by path, since the run's working
 * folder is elsewhere.
 */
export const CLEAN_SKILL = path.resolve(
  import.meta.dirname,
  '../../../../../.claude/skills/clean-transcript',
);

export type MeetingRow = NonNullable<Awaited<ReturnType<typeof findMeeting>>>;

export function findMeeting(db: Database, id: number) {
  return db.meeting.findUnique({ where: { id }, include: { project: true } });
}

/** Where a meeting's documents are on disk (documents/files.ts). */
const meetingFolder = (config: Config, meetingId: number) =>
  path.join(config.dataFolder, 'meetings', String(meetingId));

/** The user's own values win over what the calendar sync found, as everywhere else. */
const startOf = (m: MeetingRow | Prisma.MeetingGetPayload<object>) =>
  m.startsAt ?? m.syncedStartsAt;
const endOf = (m: MeetingRow | Prisma.MeetingGetPayload<object>) => m.endsAt ?? m.syncedEndsAt;

/** "Thursday, December 11, 2026, 10:00 AM–10:30 AM (Europe/Lisbon)", as the old app wrote it. */
function whenOf(meeting: MeetingRow | Prisma.MeetingGetPayload<object>): string {
  const start = startOf(meeting);
  if (!start) return 'not set';
  const day = start.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  if (meeting.isAllDay) return `${day} (all day)`;
  const time = (date: Date) =>
    date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const end = endOf(meeting);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${day}, ${time(start)}${end ? `–${time(end)}` : ''} (${zone})`;
}

interface Attendee {
  name: string | null;
  email: string | null;
  isSelf: boolean;
  response: string | null;
}
interface Recording {
  source: string;
  hasTranscript: boolean | null;
  url: string | null;
}

/** The meeting as its prompts describe it. `history` false leaves out the series, for a quick revision. */
export async function meetingInfo(
  config: Config,
  db: Database,
  meeting: MeetingRow,
  { history = true } = {},
): Promise<prompts.MeetingInfo> {
  const attendees = (meeting.attendees ?? []) as unknown as Attendee[];
  const named = (a: Attendee) => [a.name, a.email && `<${a.email}>`].filter(Boolean).join(' ');
  const me = attendees.find((a) => a.isSelf);
  const recording = meeting.recording as unknown as Recording | null;
  const start = startOf(meeting);
  const end = endOf(meeting);
  return {
    id: meeting.id,
    title: meeting.title ?? meeting.syncedTitle ?? 'Untitled meeting',
    when: whenOf(meeting),
    minutes: start && end ? Math.max(1, Math.round((+end - +start) / 60_000)) : DEFAULT_MINUTES,
    organizer: meeting.organizer,
    location: meeting.location ?? meeting.syncedLocation,
    joinUrl: meeting.joinUrl ?? meeting.syncedJoinUrl,
    me: me ? [me.name, me.email].filter(Boolean).join(' ') || null : null,
    recording: recording
      ? `${recording.source}${recording.url ? ` ${recording.url}` : ''}${recording.hasTranscript ? ', has a transcript' : ''}`
      : null,
    attendees: attendees.map(
      (a) => `- ${named(a)}${a.isSelf ? ' (me)' : ''}${a.response ? ` — ${a.response}` : ''}`,
    ),
    description: (meeting.description ?? meeting.syncedDescription ?? '').trim(),
    history: history ? await historyOf(config, db, meeting) : [],
  };
}

/** The last few meetings before this one in its series: each one's summary, and the TODOs that came of it. */
async function historyOf(config: Config, db: Database, meeting: MeetingRow): Promise<string[]> {
  const start = startOf(meeting);
  if (meeting.seriesId === null || !start) return [];
  const earlier = await db.meeting.findMany({
    where: {
      seriesId: meeting.seriesId,
      isCancelled: false,
      id: { not: meeting.id },
      OR: [{ startsAt: { lt: start } }, { startsAt: null, syncedStartsAt: { lt: start } }],
    },
    include: {
      agenda: {
        include: { actionItems: { include: { task: true }, orderBy: { id: 'asc' } } },
      },
    },
  });
  earlier.sort((a, b) => +(startOf(b) ?? 0) - +(startOf(a) ?? 0));
  const parts: string[] = [];
  for (const past of earlier.slice(0, HISTORY_SHOWN)) {
    const summary = await readDocument(config, past.id, 'summary.md');
    const todos = (past.agenda?.actionItems ?? [])
      .flatMap(({ task }) => (task && task.deletedAt === null ? [task] : []))
      .map((task) => `  - #${task.id} [${task.status}] ${task.title}`);
    parts.push(
      `### ${whenOf(past)}${summary ? `\n${summary.slice(0, HISTORY_SUMMARY_LENGTH)}` : '\n(no summary saved)'}` +
        (todos.length > 0 ? `\nTODOs I took from it:\n${todos.join('\n')}` : ''),
    );
  }
  return parts;
}

/** A meeting's document by name, trimmed: empty if it has none. */
async function readDocument(config: Config, meetingId: number, name: string): Promise<string> {
  const file = path.join(meetingFolder(config, meetingId), name);
  return (await readFile(file, 'utf8').catch(() => '')).trim();
}

/** Whether a meeting has a document by this name, as duet-lite has it recorded. */
export async function hasDocument(db: Database, meetingId: number, name: string) {
  return (await db.document.count({ where: { meetingId, name } })) > 0;
}

/** The system prompt and folders of every run on a meeting. */
export async function meetingSetting(
  config: Config,
  db: Database,
  info: prompts.MeetingInfo,
  meeting: MeetingRow,
) {
  const folder = meetingFolder(config, meeting.id);
  const { project } = meeting;
  const parts = [
    prompts.meetingSystemPrompt(info),
    project
      ? render('meeting/project', {
          key: project.key,
          title: project.title,
          status: project.status,
          brief: optional(project.brief.trim().slice(0, BRIEF_LENGTH), '\n### Project brief\n'),
        })
      : null,
    render('meeting/documents', { folder }),
    // Last before the policy: the user's own additions refine everything above.
    await userInstructions(db, 'meeting'),
  ];
  const addDirs = [folder, CLEAN_SKILL];
  const contextFolder = project?.contextFolder ?? null;
  if (contextFolder && (await isFolder(contextFolder))) addDirs.push(contextFolder);
  return {
    systemPrompt: parts.filter((part): part is string => part !== null).join('\n\n'),
    addDirs,
    cwd: project?.cwd && (await isFolder(project.cwd)) ? project.cwd : config.defaultCwd,
  };
}

/** The user's TODOs a summary matches action items against: open ones, then those closed lately. */
export async function knownTodos(db: Database, closedDays: number): Promise<string[]> {
  const since = new Date(Date.now() - closedDays * 86_400_000);
  const tasks = await db.task.findMany({
    where: {
      deletedAt: null,
      scheduleId: null,
      OR: [{ status: { notIn: ['done', 'dismissed'] } }, { updatedAt: { gte: since } }],
    },
    orderBy: { id: 'asc' },
    select: { id: true, status: true, title: true },
  });
  const isOpen = (status: string) => status !== 'done' && status !== 'dismissed';
  return [...tasks.filter((t) => isOpen(t.status)), ...tasks.filter((t) => !isOpen(t.status))].map(
    (task) => `- #${task.id} [${task.status}] ${task.title}`,
  );
}

const optional = (text: string, heading: string) => (text ? `${heading}${text}\n` : '');

async function isFolder(folder: string | null): Promise<boolean> {
  if (!folder) return false;
  return (await stat(folder).catch(() => null))?.isDirectory() ?? false;
}
