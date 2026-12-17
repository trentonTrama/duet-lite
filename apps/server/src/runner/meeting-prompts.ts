// The prompts of a meeting's runs, built from prompts/meeting/*.md: prep, the follow-up after it (transcript,
// summary, action items), the agenda, questions about it, and the calendar sync. Meeting runs (#39) fill them.
import { render, template } from './prompts.ts';

/** The meeting's documents, by what they hold. The document watcher tells them apart by these names. */
export const MEETING_DOCUMENTS = {
  prep: 'prep.md',
  summary: 'summary.md',
  transcript: 'transcript.md',
  rawTranscript: 'transcript-raw.md',
} as const;

/** Closed TODOs older than this are left out of the follow-up, so recurring work can come back as a new TODO. */
const CLOSED_MATCH_DAYS = 90;

const m = (name: string) => `meeting/${name}`;
const docs = {
  prepFile: MEETING_DOCUMENTS.prep,
  summaryFile: MEETING_DOCUMENTS.summary,
  transcriptFile: MEETING_DOCUMENTS.transcript,
  rawFile: MEETING_DOCUMENTS.rawTranscript,
};

export interface MeetingInfo {
  id: number;
  title: string;
  /** "Thu 11 Dec, 10:00–11:00", as the user reads it. */
  when: string;
  minutes: number;
  organizer: string | null;
  location: string | null;
  joinUrl: string | null;
  /** The user's own name and email. */
  me: string | null;
  /** What the calendar sync found, in a line, such as "zoom id 123 (meeting 456), has a transcript". */
  recording: string | null;
  /** "Dana Reyes <dana@example.com> (me) — accepted", one each. */
  attendees: string[];
  description: string;
  /** Earlier meetings in the series: "### <when>", their summary, and the TODOs taken. Empty for none. */
  history: string[];
}

export function meetingBrief(meeting: MeetingInfo): string {
  const line = (label: string, value: string | null) => (value ? `- ${label}: ${value}\n` : '');
  return render(m('brief'), {
    title: meeting.title,
    when: meeting.when,
    details:
      line('Organizer', meeting.organizer) +
      line('Location', meeting.location) +
      line('Join link', meeting.joinUrl) +
      line('I am', meeting.me) +
      line('Recording found by sync', meeting.recording),
    attendees:
      meeting.attendees.length > 0 ? `\nAttendees:\n${meeting.attendees.join('\n')}\n` : '',
    description: meeting.description ? `\nInvite description:\n${meeting.description}\n` : '',
    history:
      meeting.history.length > 0
        ? `${render(m('history'), { meetings: meeting.history.join('\n\n') })}\n`
        : '',
  });
}

const readAgenda = (api: string, meetingId: number) => render(m('read-agenda'), { api, meetingId });
const agendaApi = (api: string, meetingId: number) => render(m('agenda-api'), { api, meetingId });

export function prepPrompt(meeting: MeetingInfo, api: string): string {
  return render(m('prep'), {
    brief: meetingBrief(meeting),
    prepFile: docs.prepFile,
    readAgenda: readAgenda(api, meeting.id),
  });
}

export interface SummaryOptions {
  /** Where the transcript is: pasted by the user, pulled before, or still to find. */
  transcript: 'pasted' | 'saved' | 'find';
  /** "#12 [open] Book the venue", open first, then those closed in the last 90 days. */
  todos: string[];
  /** The clean-transcript skill, and its WebVTT converter. */
  cleanSkill: string;
  vttToMd: string;
}

export function summaryPrompt(meeting: MeetingInfo, api: string, options: SummaryOptions): string {
  return render(m('summary'), {
    brief: meetingBrief(meeting),
    getTranscript: render(m(`transcript-${options.transcript}`), { rawFile: docs.rawFile }),
    transcriptFile: docs.transcriptFile,
    rawFile: docs.rawFile,
    summaryFile: docs.summaryFile,
    cleanSkill: options.cleanSkill,
    vttToMd: options.vttToMd,
    noTodos: options.todos.length > 0 ? '' : ' (there are none right now)',
    closedDays: CLOSED_MATCH_DAYS,
    actionItemApi: render(m('summary-api'), { api, meetingId: meeting.id }),
    todos:
      options.todos.length > 0
        ? render(m('summary-todos'), {
            todos: options.todos.map((todo) => `   ${todo}`).join('\n'),
          })
        : '',
  });
}

export function askPrompt(meeting: { id: number }, question: string, api: string): string {
  return render(m('ask'), {
    question,
    ...docs,
    readAgenda: readAgenda(api, meeting.id),
  });
}

/** A new agenda, or a change to the one there is, as the user asked. */
export function agendaPrompt(
  meeting: MeetingInfo,
  api: string,
  options: { instructions: string | null; hasAgenda: boolean; hasPrep: boolean },
): string {
  if (options.hasAgenda && options.instructions) {
    return render(m('agenda-revise'), {
      instructions: options.instructions,
      minutes: meeting.minutes,
      agendaApi: agendaApi(api, meeting.id),
      brief: meetingBrief(meeting),
    });
  }
  return render(m('agenda-new'), {
    // A meeting has one agenda, and only the app changes its goal: replacing it means replacing its items.
    replace: options.hasAgenda
      ? ' (replace the current one: keep the agenda and its goal, delete its items and add the new ones)'
      : '',
    brief: meetingBrief(meeting),
    prep: options.hasPrep ? `My prep notes are in \`${docs.prepFile}\`: build on them.\n` : '',
    wanted: options.instructions ? `What I want from it: ${options.instructions}\n` : '',
    minutes: meeting.minutes,
    agendaApi: agendaApi(api, meeting.id),
  });
}

/** Added to the system prompt of every run on a meeting. */
export function meetingSystemPrompt(meeting: MeetingInfo): string {
  return render(m('system'), {
    documents: Object.values(MEETING_DOCUMENTS).join(', '),
    transcriptFile: docs.transcriptFile,
    rawFile: docs.rawFile,
    brief: meetingBrief(meeting),
  });
}

export interface SyncRange {
  from: string;
  to: string;
  now: Date;
  timeZone: string;
  /** "OFF: Team offsite — first line of its brief", for projects that aren't done. */
  projects: string[];
}

export function syncPrompt({ from, to, now, timeZone, projects }: SyncRange): string {
  const pastEnd = new Date(Math.min(Date.parse(to), now.getTime())).toISOString();
  return render(m('sync'), {
    timeZone,
    now: now.toISOString(),
    from,
    to,
    recordings:
      Date.parse(from) < now.getTime()
        ? render(m('sync-recordings'), { from, pastEnd })
        : template(m('sync-no-recordings')),
    projects:
      projects.length > 0
        ? render(m('sync-projects'), { projects: projects.map((p) => `- ${p}`).join('\n') })
        : template(m('sync-no-projects')),
  });
}
