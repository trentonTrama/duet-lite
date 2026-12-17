// What Claude does on a meeting, as the old app did: draft or revise its agenda, prepare for it, and follow up on
// it (the transcript, a summary and action items). Each stage of the meeting has a conversation of its own, which its
// runs post in, all in one session per agent on the meeting. The wording is in prompts/meeting/ (meeting-prompts.ts).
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

interface Stage {
  title: string;
  kinds: MeetingKind[];
}

/**
 * The conversation each kind of run posts in: one for getting ready, one for what came of it, so each can be found
 * and followed up on its own. The action items' is the summary run's to start (prompts/meeting/summary.md).
 */
const GETTING_READY: Stage = { title: 'Agenda and prep', kinds: ['agenda', 'prep'] };
const WHAT_CAME_OF_IT: Stage = { title: 'Summary', kinds: ['summary'] };
const stageOf = (kind: MeetingKind) => (kind === 'summary' ? WHAT_CAME_OF_IT : GETTING_READY);
/** What the one conversation for all of it was called, before each stage had its own. */
const OLD_TITLE = 'Agenda, prep and summary';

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

  /** createMeetingRun. Shows in its stage's conversation as the user asking, as the old app's buttons did. */
  async start(meetingId: number, body: MeetingRunCreate): Promise<Run> {
    const meeting = await findMeeting(this.db, meetingId);
    if (!meeting) throw new ApiError(404, 'not_found', 'That meeting no longer exists.');
    if (!isMeetingKind(body.kind)) return this.replies.start(meeting, body.kind);
    const instructions = body.instructions?.trim().slice(0, NOTES_LENGTH) || null;
    const agentId = await agentsRepository(this.db).claudeId();
    const conversationId = await this.stageConversation(meeting, agentId, body.kind);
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
   * Where compact and fresh say what they did: where the agent last worked on the meeting, if that's still in view.
   */
  async lastConversation(meeting: MeetingRow, agentId: number): Promise<number> {
    const last = await this.db.run.findFirst({
      where: { meetingId: meeting.id, agentId, conversation: { isArchived: false } },
      orderBy: { id: 'desc' },
      select: { conversationId: true },
    });
    return last?.conversationId ?? this.stageConversation(meeting, agentId, 'prep');
  }

  /**
   * The conversation this kind of run posts in: its stage's, if there's one still in view, else a new one.
   * Not one the user started, such as a question or a comment: this work would be lost inside it. And not one that
   * holds another stage's work too, from before each had its own.
   */
  private async stageConversation(
    meeting: MeetingRow,
    agentId: number,
    kind: MeetingKind,
  ): Promise<number> {
    const { title, kinds } = stageOf(kind);
    const others = KINDS.filter((other) => !kinds.includes(other));
    const first = await this.db.conversation.findFirst({
      where: {
        meetingId: meeting.id,
        isArchived: false,
        runs: { some: { kind: { in: kinds } }, none: { kind: { in: others } } },
      },
      orderBy: { id: 'asc' },
      select: { id: true, title: true },
    });
    if (first && first.title !== OLD_TITLE) return first.id;
    const saved = await this.events.afterSave(
      () =>
        first
          ? this.db.conversation.update({ where: { id: first.id }, data: { title } })
          : this.db.conversation.create({
              data: {
                meetingId: meeting.id,
                projectId: meeting.projectId,
                title,
                agents: { create: { agentId } },
              },
            }),
      (row) => [
        changed({
          change: first ? 'updated' : 'created',
          resource: 'conversation',
          id: row.id,
          meetingId: meeting.id,
          conversationId: row.id,
        }),
      ],
    );
    return saved.id;
  }
}
