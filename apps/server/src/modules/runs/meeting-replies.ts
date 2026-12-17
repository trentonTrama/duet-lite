// What agents do in a meeting's conversations, besides its agenda, prep and summary (meeting-runs.ts): answer the
// user's messages, and compact their session on the meeting or start it afresh. A reply, compact or fresh run with
// a meeting is this file's; the rest go on to the task's work.
import type { Run } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { conversationReply } from '../../runner/conversation-prompts.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import type { Invocation, RunWork } from '../../runner/work.ts';
import { whoAnswers } from '../conversations/messages.service.ts';
import { findMeeting, meetingInfo, meetingSetting, type MeetingRow } from './meeting-context.ts';
import { sessionOf, type Session } from './task-context.ts';
import { sessionKinds } from './task-run-kinds.ts';
import type { SavedMessage } from './task-runs.ts';

const KINDS = ['reply', 'compact', 'fresh'] as const;

/** What these use of MeetingRuns. */
export interface MeetingTools {
  lastConversation(meeting: MeetingRow, agentId: number): Promise<number>;
  say(run: Run, kind: 'message' | 'status' | 'error', body: string): Promise<void>;
}

export class MeetingReplies {
  private readonly config: Config;
  private readonly db: Database;
  private readonly queue: RunQueue;
  private readonly tools: MeetingTools;

  constructor(config: Config, db: Database, queue: RunQueue, tools: MeetingTools) {
    this.config = config;
    this.db = db;
    this.queue = queue;
    this.tools = tools;
  }

  /** After the task's kinds, before the standalone conversation's: those wrap what this registers. */
  register(runner: Runner): void {
    const { compact, fresh } = sessionKinds(this);
    const mine = { reply: this.replyWork(), compact, fresh };
    for (const kind of KINDS) runner.register(kind, onMeeting(mine[kind], runner.workOf(kind)));
  }

  /** The user wrote in one of a meeting's conversations: the agents it's for answer, one run each. */
  async answer(message: SavedMessage): Promise<void> {
    // The message is saved by now: a run that can't start mustn't fail the request that saved it.
    await this.answerRuns(message).catch(report);
  }

  private async answerRuns(message: SavedMessage): Promise<void> {
    const conversation = await this.db.conversation.findUnique({
      where: { id: message.conversationId },
      select: { meetingId: true },
    });
    if (conversation?.meetingId == null) return;
    // Only the user's messages get answers (whoAnswers), so agents can't keep each other going.
    for (const agentId of await whoAnswers(this.db, message)) {
      await this.queue.add({
        agentId,
        kind: 'reply',
        meetingId: conversation.meetingId,
        conversationId: message.conversationId,
        trigger: 'user',
        instructions: message.body,
      });
    }
  }

  /**
   * createMeetingRun's compact and fresh: on every session an agent has on the meeting, each posting where
   * the agent last worked on it. Answers with the first agent's run.
   */
  async start(meeting: MeetingRow, kind: 'compact' | 'fresh'): Promise<Run> {
    const worked = await this.db.run.findMany({
      where: { meetingId: meeting.id, sessionId: { not: null } },
      distinct: ['agentId'],
      orderBy: { agentId: 'asc' },
      select: { agentId: true },
    });
    const added: Run[] = [];
    for (const { agentId } of worked) {
      const { sessionId } = await sessionOf(this.db, { agentId }, { meetingId: meeting.id });
      if (sessionId === null) continue;
      const conversationId = await this.tools.lastConversation(meeting, agentId);
      added.push(
        await this.queue.add({
          agentId,
          kind,
          meetingId: meeting.id,
          conversationId,
          trigger: 'user',
        }),
      );
    }
    const [first] = added;
    if (!first) {
      throw new ApiError(
        400,
        'bad_request',
        kind === 'compact'
          ? 'Nothing to compact yet: Claude has no session on this meeting.'
          : 'Claude has no session on this meeting yet: its next run starts one.',
      );
    }
    return first;
  }

  async invoke(
    run: Run,
    activity: string,
    prompt: (session: Session) => string | Promise<string>,
  ): Promise<Invocation> {
    const meeting = run.meetingId === null ? null : await findMeeting(this.db, run.meetingId);
    if (!meeting) throw new Error('That meeting no longer exists.');
    const session = await sessionOf(this.db, run, { meetingId: meeting.id });
    const info = await meetingInfo(this.config, this.db, meeting);
    return {
      ...(await meetingSetting(this.config, this.db, info, meeting)),
      prompt: await prompt(session),
      resumeSessionId: session.sessionId,
      activity,
    };
  }

  say(run: Run, kind: 'message' | 'status' | 'error', body: string): Promise<void> {
    return this.tools.say(run, kind, body);
  }

  /** The message as the user wrote it, as the old app sent its meeting thread's, after a fresh start's handoff. */
  private replyWork(): RunWork {
    return {
      prepare: (run) =>
        this.invoke(run, 'Thinking…', (session) =>
          conversationReply({
            message: run.instructions ?? '',
            handoff: session.handoff,
            earlier: [],
          }),
        ),
      finish: (run, outcome) => this.say(run, outcome.isError ? 'error' : 'message', outcome.text),
    };
  }
}

/** A meeting's run of this kind is this file's; any other goes on to the work registered before. */
function onMeeting(mine: RunWork, theirs: RunWork | undefined): RunWork {
  const pick = (run: Run): RunWork => {
    if (run.meetingId !== null) return mine;
    if (!theirs) throw new Error(`Nothing does “${run.kind}” runs here yet.`);
    return theirs;
  };
  return {
    prepare: (run) => pick(run).prepare(run),
    finish: async (run, outcome) => {
      await pick(run).finish?.(run, outcome);
    },
    ended: async (run) => {
      if (run.meetingId !== null || theirs) await pick(run).ended?.(run);
    },
  };
}

// Starting a run is extra to what the request did, so its failure goes to the server's output instead.
function report(error: unknown): void {
  process.stderr.write(
    `Couldn’t start Claude: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}
