// What Claude does on a meeting, as the old app did: draft or revise its agenda, prepare for it, and follow up on
// it (the transcript, a summary and action items). Each run posts in the meeting's conversation, in one session
// per agent on the meeting. The wording is in prompts/meeting/ (meeting-prompts.ts).
import path from 'node:path';
import type { MeetingRunCreate, Run } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import * as prompts from '../../runner/meeting-prompts.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import type { Invocation, RunWork } from '../../runner/work.ts';
import { agentsRepository } from '../conversations/agents.repository.ts';
import {
  CLEAN_SKILL,
  findMeeting,
  hasDocument,
  knownTodos,
  meetingInfo,
  meetingSetting,
  type MeetingRow,
} from './meeting-context.ts';
import { MeetingReplies } from './meeting-replies.ts';
import { writeMessage } from './run-messages.ts';
import { apiOf, sessionOf } from './task-context.ts';
import type { SavedMessage } from './task-runs.ts';

/** The kinds of run this file does. Replies, compact and fresh are meeting-replies.ts's. */
const KINDS = ['agenda', 'prep', 'summary'] as const;
type MeetingKind = (typeof KINDS)[number];
const isMeetingKind = (kind: string): kind is MeetingKind => KINDS.includes(kind as MeetingKind);

/** As much of the user's notes as the old app sent. */
const NOTES_LENGTH = 4000;
/** Closed TODOs a summary still matches against: the prompt says how many days (meeting-prompts.ts). */
const CLOSED_MATCH_DAYS = 90;

/** What its runs' conversation is called, among the meeting's others. */
const MAIN_TITLE = 'Agenda, prep and summary';

const PREP_DOCUMENT = 'prep.md';
const RAW_TRANSCRIPT = 'transcript-raw.md';

export class MeetingRuns {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;
  private readonly queue: RunQueue;
  /** Replies in its conversations, compact and fresh. */
  private readonly replies: MeetingReplies;

  constructor(config: Config, db: Database, events: Events, queue: RunQueue) {
    this.config = config;
    this.db = db;
    this.events = events;
    this.queue = queue;
    this.replies = new MeetingReplies(config, db, queue, this);
  }

  /** After the task's kinds, before the standalone conversation's: replies wrap the task's work. */
  register(runner: Runner): void {
    for (const kind of KINDS) runner.register(kind, this.work(kind));
    this.replies.register(runner);
  }

  /** The user wrote in one of a meeting's conversations. */
  answer(message: SavedMessage): Promise<void> {
    return this.replies.answer(message);
  }

  /** createMeetingRun. Shows in the meeting's conversation as the user asking, as the old app's buttons did. */
  async start(meetingId: number, body: MeetingRunCreate): Promise<Run> {
    const meeting = await findMeeting(this.db, meetingId);
    if (!meeting) throw new ApiError(404, 'not_found', 'That meeting no longer exists.');
    if (!isMeetingKind(body.kind)) return this.replies.start(meeting, body.kind);
    const instructions = body.instructions?.trim().slice(0, NOTES_LENGTH) || null;
    const agentId = await agentsRepository(this.db).claudeId();
    const conversationId = await this.mainConversation(meeting, agentId);
    await writeMessage(
      this.db,
      this.events,
      'user',
      conversationId,
      'message',
      await this.asked(meeting, body.kind, instructions),
    );
    return this.queue.add({
      agentId,
      kind: body.kind,
      meetingId,
      conversationId,
      trigger: 'user',
      instructions,
    });
  }

  /** What the user asked, as the old app worded it. */
  private async asked(meeting: MeetingRow, kind: MeetingKind, instructions: string | null) {
    if (kind === 'agenda') {
      if (!instructions) return 'Draft an agenda for this meeting.';
      return (await this.hasAgenda(meeting.id))
        ? `Improve the agenda: ${instructions}`
        : `Draft an agenda. ${instructions}`;
    }
    const label =
      kind === 'prep'
        ? 'Prepare for this meeting.'
        : 'Pull the transcript and summarize this meeting.';
    return instructions ? `${label}\n\n${instructions}` : label;
  }

  private work(kind: MeetingKind): RunWork {
    return {
      prepare: (run) => this.invoke(run, kind),
      finish: (run, outcome) => this.say(run, outcome.isError ? 'error' : 'message', outcome.text),
    };
  }

  async invoke(run: Run, kind: MeetingKind): Promise<Invocation> {
    const meeting = run.meetingId === null ? null : await findMeeting(this.db, run.meetingId);
    if (!meeting) throw new Error('That meeting no longer exists.');
    const session = await sessionOf(this.db, run, { meetingId: meeting.id });
    const instructions = run.instructions ?? null;
    const hasAgenda = await this.hasAgenda(meeting.id);
    // Revising an agenda needs only the meeting's basics; anything new gets the series' history too.
    const info = await meetingInfo(this.config, this.db, meeting, {
      history: !(kind === 'agenda' && hasAgenda && instructions),
    });
    const { prompt, activity } = await this.promptFor(kind, meeting, info, {
      instructions,
      hasAgenda,
    });
    const setting = await meetingSetting(this.config, this.db, info, meeting);
    return { ...setting, prompt, resumeSessionId: session.sessionId, activity };
  }

  private async promptFor(
    kind: MeetingKind,
    meeting: MeetingRow,
    info: prompts.MeetingInfo,
    { instructions, hasAgenda }: { instructions: string | null; hasAgenda: boolean },
  ): Promise<{ prompt: string; activity: string }> {
    const api = apiOf(this.config);
    const notes = (prompt: string) =>
      instructions ? `${prompt}\n\nMy notes on this:\n${instructions}` : prompt;
    if (kind === 'agenda') {
      const hasPrep = await hasDocument(this.db, meeting.id, PREP_DOCUMENT);
      return {
        prompt: prompts.agendaPrompt(info, api, { instructions, hasAgenda, hasPrep }),
        activity: hasAgenda && instructions ? 'Revising the agenda…' : 'Drafting the agenda…',
      };
    }
    if (kind === 'prep') {
      return {
        prompt: notes(prompts.prepPrompt(info, api)),
        activity: 'Preparing for the meeting…',
      };
    }
    // The raw transcript is saved: one the user added, or one an earlier summary pulled.
    const isSaved = await hasDocument(this.db, meeting.id, RAW_TRANSCRIPT);
    const prompt = prompts.summaryPrompt(info, api, {
      transcript: isSaved ? 'saved' : 'find',
      todos: await knownTodos(this.db, CLOSED_MATCH_DAYS),
      cleanSkill: path.join(CLEAN_SKILL, 'SKILL.md'),
      vttToMd: path.join(CLEAN_SKILL, 'scripts', 'vtt-to-md.mjs'),
    });
    return {
      prompt: notes(prompt),
      activity: isSaved
        ? 'Cleaning up the transcript and summarizing…'
        : 'Pulling the transcript and summarizing…',
    };
  }

  async say(run: Run, kind: 'message' | 'status' | 'error', body: string): Promise<void> {
    if (run.conversationId !== null) {
      await writeMessage(this.db, this.events, run, run.conversationId, kind, body);
    }
  }

  private async hasAgenda(meetingId: number): Promise<boolean> {
    return (await this.db.agenda.count({ where: { meetingId } })) > 0;
  }

  /**
   * The meeting's conversation its runs post in: the one they're in already, if it's still in view, else a new one.
   * Not one the user started, such as a question or a comment: this work would be lost inside it.
   */
  async mainConversation(meeting: MeetingRow, agentId: number): Promise<number> {
    const first = await this.db.conversation.findFirst({
      where: {
        meetingId: meeting.id,
        isArchived: false,
        runs: { some: { kind: { in: [...KINDS] } } },
      },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (first) return first.id;
    const made = await this.events.afterSave(
      () =>
        this.db.conversation.create({
          data: {
            meetingId: meeting.id,
            projectId: meeting.projectId,
            title: MAIN_TITLE,
            agents: { create: { agentId } },
          },
        }),
      (row) => [
        changed({
          change: 'created',
          resource: 'conversation',
          id: row.id,
          meetingId: meeting.id,
          conversationId: row.id,
        }),
      ],
    );
    return made.id;
  }
}
