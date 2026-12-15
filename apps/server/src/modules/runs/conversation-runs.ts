// What agents do in a conversation that stands alone: answer the user's messages, each agent in a session of its
// own, and compact that session or start it afresh. A task's conversations are task-runs.ts's.
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ConversationRunCreate, Run, RunKind } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import type { Events } from '../../http/events.ts';
import {
  conversationReply,
  conversationSystem,
  type SaidInfo,
} from '../../runner/conversation-prompts.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import type { Invocation, RunWork } from '../../runner/work.ts';
import { userInstructions } from '../../runner/user-instructions.ts';
import { whoAnswers } from '../conversations/messages.service.ts';
import { wholePost } from '../conversations/posts.ts';
import { ConversationNaming } from './conversation-naming.ts';
import { writeMessage } from './run-messages.ts';
import { apiOf, sessionOf, type Session } from './task-context.ts';
import { sessionKinds } from './task-run-kinds.ts';
import type { SavedMessage } from './task-runs.ts';

/** The kinds of run a standalone conversation has. The same kinds on a task are the task's. */
const KINDS = ['reply', 'compact', 'fresh'] as const satisfies RunKind[];

const isStandalone = (place: { taskId: number | null; meetingId: number | null }) =>
  place.taskId === null && place.meetingId === null;

export class ConversationRuns {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;
  private readonly queue: RunQueue;
  /** Names any conversation started without a title, not only one standing alone. */
  readonly naming: ConversationNaming;

  constructor(config: Config, db: Database, events: Events, queue: RunQueue) {
    this.config = config;
    this.db = db;
    this.events = events;
    this.queue = queue;
    this.naming = new ConversationNaming(config, db, events, queue);
  }

  /** After the task's kinds: a run of these kinds on no task or meeting is this conversation's. */
  register(runner: Runner): void {
    const { compact, fresh } = sessionKinds(this);
    const mine = { reply: this.replyWork(), compact, fresh };
    for (const kind of KINDS) runner.register(kind, either(mine[kind], runner.workOf(kind)));
  }

  /** The user wrote in a conversation standing alone: the agents it's for answer, one run each. */
  async answer(message: SavedMessage): Promise<void> {
    await this.naming.answer(message);
    // The message is saved by now: a run that can't start mustn't fail the request that saved it.
    await this.answerRuns(message).catch(report);
  }

  private async answerRuns(message: SavedMessage): Promise<void> {
    const conversation = await this.db.conversation.findUnique({
      where: { id: message.conversationId },
      select: { taskId: true, meetingId: true },
    });
    if (!conversation || !isStandalone(conversation)) return;
    // Only the user's messages get answers (whoAnswers), so agents can't keep each other going.
    for (const agentId of await whoAnswers(this.db, message)) {
      await this.queue.add({
        agentId,
        kind: 'reply',
        conversationId: message.conversationId,
        trigger: 'user',
        instructions: message.body,
      });
    }
  }

  /**
   * createConversationRun: compacts, or starts afresh, every session its agents have in it, as the spec's one
   * conversation has one session per agent. Answers with the first agent's run.
   */
  async start(conversationId: number, body: ConversationRunCreate): Promise<Run> {
    const conversation = await this.db.conversation.findUnique({
      where: { id: conversationId },
      select: { taskId: true, meetingId: true, agents: { orderBy: { position: 'asc' } } },
    });
    if (!conversation) throw new ApiError(404, 'not_found', 'That conversation no longer exists.');
    if (!isStandalone(conversation)) {
      throw badRequest(
        'This conversation belongs to a task or a meeting: start the run on the task or meeting.',
      );
    }
    const added: Run[] = [];
    for (const { agentId } of conversation.agents) {
      const { sessionId } = await sessionOf(this.db, { agentId }, { conversationId });
      if (sessionId === null) continue;
      added.push(
        await this.queue.add({ agentId, kind: body.kind, conversationId, trigger: 'user' }),
      );
    }
    const [first] = added;
    if (!first) {
      throw badRequest(
        body.kind === 'compact'
          ? 'Nothing to compact yet: no agent has a session in this conversation.'
          : 'No agent has a session in this conversation yet: its next message starts one.',
      );
    }
    return first;
  }

  async invoke(
    run: Run,
    activity: string,
    prompt: (session: Session) => string | Promise<string>,
  ): Promise<Invocation> {
    const conversation =
      run.conversationId === null
        ? null
        : await this.db.conversation.findUnique({
            where: { id: run.conversationId },
            include: {
              agents: { orderBy: { position: 'asc' }, include: { agent: true } },
              tags: { orderBy: { id: 'asc' } },
              project: { select: { cwd: true, key: true, title: true, status: true, brief: true } },
            },
          });
    if (!conversation) throw new Error('That conversation no longer exists.');
    const agent = await this.db.agent.findUnique({ where: { id: run.agentId } });
    if (!agent) throw new Error('That agent no longer exists.');
    const session = await sessionOf(this.db, run, { conversationId: conversation.id });
    // Its documents' folder (documents/files.ts): the watcher records what Claude saves there.
    const folder = path.join(this.config.dataFolder, 'conversations', String(conversation.id));
    await mkdir(folder, { recursive: true });
    return {
      systemPrompt: [
        conversationSystem({
          agent,
          others: conversation.agents
            .map((included) => included.agent)
            .filter((other) => other.id !== agent.id && other.isEnabled),
          tags: conversation.tags,
          project: conversation.project,
          conversationId: conversation.id,
          folder,
          api: apiOf(this.config),
        }),
        // Last before the policy: the user's own additions refine everything above.
        await userInstructions(this.db, 'conversation'),
      ]
        .filter(Boolean)
        .join('\n\n'),
      addDirs: [folder],
      cwd: await workingFolder(conversation.project?.cwd ?? null, this.config.defaultCwd),
      prompt: await prompt(session),
      resumeSessionId: session.sessionId,
      activity,
    };
  }

  async say(run: Run, kind: 'message' | 'status' | 'error', body: string): Promise<void> {
    if (run.conversationId !== null) {
      await writeMessage(this.db, this.events, run, run.conversationId, kind, body);
    }
  }

  private replyWork(): RunWork {
    return {
      prepare: (run) =>
        this.invoke(run, 'Thinking…', async (session) =>
          conversationReply({
            message: run.instructions ?? '',
            handoff: session.handoff,
            earlier: await this.earlier(run),
          }),
        ),
      finish: (run, outcome) => this.say(run, outcome.isError ? 'error' : 'message', outcome.text),
    };
  }

  /**
   * What the user and the other agents said since this agent last worked here, which its session hasn't seen: the
   * user's messages to others, their answers, and the user's notes. Not the message it's answering.
   */
  private async earlier(run: Run): Promise<SaidInfo[]> {
    if (run.conversationId === null) return [];
    // Its last answer that finished: compact, fresh or a failed answer showed it nothing new.
    const before = await this.db.run.findFirst({
      where: {
        conversationId: run.conversationId,
        agentId: run.agentId,
        kind: 'reply',
        status: 'done',
        id: { lt: run.id },
      },
      orderBy: { id: 'desc' },
      select: { createdAt: true },
    });
    const said = await this.db.message.findMany({
      where: {
        conversationId: run.conversationId,
        // What people and agents said: not duet-lite's own notes, such as a schedule's.
        author: { in: ['user', 'agent'] },
        kind: { in: ['message', 'note'] },
        // Not its own: its session has those. (A plain `not` would drop the user's, whose agentId is null.)
        OR: [{ agentId: null }, { agentId: { not: run.agentId } }],
        createdAt: { gt: before?.createdAt ?? new Date(0), lte: new Date(run.createdAt) },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { agent: { select: { handle: true } } },
    });
    const last = said.at(-1);
    const answering =
      last?.author === 'user' && last.kind === 'message' && last.body === run.instructions;
    return (answering ? said.slice(0, -1) : said).map((message) => ({
      handle: message.author === 'user' ? null : (message.agent?.handle ?? 'agent'),
      kind: message.kind,
      body: wholePost(message),
    }));
  }
}

/** A task's or a meeting's run of this kind goes to their work; a standalone conversation's, to this one's. */
function either(mine: RunWork, theirs: RunWork | undefined): RunWork {
  const pick = (run: Run): RunWork => {
    if (isStandalone(run)) return mine;
    if (!theirs) throw new Error(`Nothing does “${run.kind}” runs here yet.`);
    return theirs;
  };
  return {
    prepare: (run) => pick(run).prepare(run),
    finish: async (run, outcome) => {
      await pick(run).finish?.(run, outcome);
    },
    ended: async (run) => {
      if (isStandalone(run) || theirs) await pick(run).ended?.(run);
    },
  };
}

/** The project's folder, unless it's gone: then the default, so an answer doesn't fail on a moved folder. */
async function workingFolder(projectCwd: string | null, fallback: string): Promise<string> {
  if (projectCwd === null) return fallback;
  return (await stat(projectCwd).catch(() => null))?.isDirectory() ? projectCwd : fallback;
}

const badRequest = (message: string) => new ApiError(400, 'bad_request', message);

// Starting a run is extra to what the request did, so its failure goes to the server's output instead.
function report(error: unknown): void {
  process.stderr.write(
    `Couldn’t start Claude: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}
