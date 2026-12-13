// Claude's runs on a task: planning it, and answering in its conversations. Adding a TODO plans it, and the user's
// message in one of its conversations is answered (the spec's createTaskRun). The runner does the rest.
import type { Run, ServerEvent, TaskRunCreate } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import type { Outcome } from '../../runner/stream.ts';
import * as prompts from '../../runner/task-prompts.ts';
import type { Invocation, RunWork } from '../../runner/work.ts';
import { agentsRepository } from '../conversations/agents.repository.ts';
import { whoAnswers } from '../conversations/messages.service.ts';
import { checkLessons, nameTask, registerLessons, tellParent } from './task-follow-ups.ts';
import { checkPlanAfter, registerKinds, startFields } from './task-run-kinds.ts';
import {
  apiOf,
  findTask,
  infoOf,
  sessionOf,
  taskSetting,
  type Session,
  type TaskRow,
} from './task-context.ts';

/** Claude may split a reply into threads, each starting with a "@@ Title" line. */
const THREAD_MARK = /^@@[ \t]+(.+?)[ \t]*$/gm;
/** As many threads as the old app made from one reply. */
const MAX_THREADS = 8;
const TITLE_LENGTH = 120;

/** A message, once saved, for the runs that answer it. */
export interface SavedMessage {
  conversationId: number;
  author: string;
  kind: string;
  body: string;
}

export class TaskRuns {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;
  private readonly queue: RunQueue;
  /** Tasks being named, one after another. */
  private naming: Promise<void> = Promise.resolve();

  constructor(config: Config, db: Database, events: Events, queue: RunQueue) {
    this.config = config;
    this.db = db;
    this.events = events;
    this.queue = queue;
  }

  register(runner: Runner): void {
    runner.register('plan', this.work('plan'));
    runner.register('reply', this.work('reply'));
    registerKinds(runner, this.db, this.queue, this);
    registerLessons(runner, this.db, this);
  }

  /**
   * A task was added: Claude names it if it has no title, then plans a TODO it's on for, as the old app did, so
   * the plan uses the real title. Never fails the request that added it.
   */
  async added(taskId: number): Promise<void> {
    const task = await findTask(this.db, taskId).catch(report);
    if (!task) return;
    const plan = async () => {
      const current = await findTask(this.db, taskId);
      if (current?.isClaudeEnabled && current.scheduleId === null) {
        await this.start(taskId, { kind: 'plan' }, 'user');
      }
    };
    const cli = task.isTitlePending ? this.queue.quickCli() : null;
    if (!cli) {
      // Closing: the next start ends its naming (endNamingLeftOver).
      await plan().catch(report);
      return;
    }
    // In the background: naming takes a few seconds, and the request has its answer already.
    this.naming = this.naming
      .then(() => nameTask(this.config, this.db, this.events, cli, task))
      .catch(report)
      .then(plan)
      .catch(report);
  }

  /** Waits for tasks being named. For tests. */
  named(): Promise<void> {
    return this.naming;
  }

  /** A task is done: the TODO it's inside hears about it. Never fails the request that closed it. */
  async closed(taskId: number): Promise<void> {
    await tellParent(this.db, this.queue, this, taskId).catch(report);
  }

  /** createTaskRun, and the runs duet-lite starts by itself. */
  async start(taskId: number, body: TaskRunCreate, trigger: Run['trigger'] = 'user'): Promise<Run> {
    const task = await findTask(this.db, taskId);
    if (!task) throw new ApiError(404, 'not_found', 'That task no longer exists.');
    if (!task.isClaudeEnabled) {
      throw new ApiError(400, 'bad_request', 'Claude is off for this task: turn it on first.');
    }
    if (body.kind === 'lessons') await checkLessons(this.db, taskId);
    const agentId = await agentsRepository(this.db).claudeId();
    const { opening, ...fields } = await startFields(this.db, task, body, agentId);
    const conversationId = await this.mainConversation(task, agentId);
    // A saved prompt shows in the conversation as the user's, as the old app's actions did. Not answered as a
    // message: its own run answers it.
    if (opening) await this.write('user', conversationId, 'message', opening);
    return this.queue.add({ agentId, kind: body.kind, taskId, conversationId, trigger, ...fields });
  }

  /** The user wrote in one of a task's conversations: the agents it's for answer, one run each. */
  async answer(message: SavedMessage): Promise<void> {
    // The message is saved by now: a run that can't start mustn't fail the request that saved it.
    await this.answerRuns(message).catch(report);
  }

  private async answerRuns(message: SavedMessage): Promise<void> {
    const conversation = await this.db.conversation.findUnique({
      where: { id: message.conversationId },
      select: { taskId: true },
    });
    if (conversation?.taskId == null) return;
    for (const agentId of await whoAnswers(this.db, message)) {
      await this.queue.add({
        agentId,
        kind: 'reply',
        taskId: conversation.taskId,
        conversationId: message.conversationId,
        trigger: 'user',
        instructions: message.body,
      });
    }
  }

  private work(kind: 'plan' | 'reply'): RunWork {
    return {
      prepare: (run) =>
        this.invoke(run, kind === 'reply' ? 'Thinking…' : planActivity, (task, session) =>
          kind === 'plan'
            ? withNotes(planPrompt(this.config, task, session.sessionId), run.instructions)
            : this.replyPrompt(run, task, session),
        ),
      finish: async (run, outcome) => {
        await this.post(run, outcome);
        if (kind === 'reply') await checkPlanAfter(this.db, this.queue, run, outcome);
      },
    };
  }

  async invoke(
    run: Run,
    activity: string | ((session: Session) => string),
    prompt: (task: TaskRow, session: Session) => string | Promise<string>,
  ): Promise<Invocation> {
    const task = await this.taskOf(run);
    const session = await sessionOf(this.db, run, task.id);
    return {
      ...(await taskSetting(this.config, this.db, task)),
      prompt: await prompt(task, session),
      cwd: task.cwd,
      resumeSessionId: session.sessionId,
      activity: typeof activity === 'string' ? activity : activity(session),
    };
  }

  async say(run: Run, kind: 'status' | 'error', body: string): Promise<void> {
    if (run.conversationId !== null) await this.write(run, run.conversationId, kind, body);
  }

  private async taskOf(run: Run): Promise<TaskRow> {
    const task = run.taskId === null ? null : await findTask(this.db, run.taskId);
    if (!task) throw new Error('That task no longer exists.');
    return task;
  }

  private async replyPrompt(
    run: Run,
    task: TaskRow,
    session: { sessionId: string | null; handoff: string },
  ) {
    let message = run.instructions ?? '';
    const conversationId = run.conversationId;
    if (conversationId !== null && conversationId !== (await this.firstConversation(task.id))) {
      message = prompts.replyInThreadPrompt({
        thread: await this.threadName(conversationId),
        where: '',
        unsentNotes: await this.unsentNotes(run, conversationId),
        message,
      });
    }
    // No session yet (a fresh start, or Claude turned on later): give the new session its bearings.
    if (session.sessionId === null) {
      message = prompts.newSessionPrompt(infoOf(task), session.handoff, message);
    }
    return message;
  }

  /** "the thread "Venue"", or who started it with what, as the old app named threads. */
  private async threadName(conversationId: number): Promise<string> {
    const conversation = await this.db.conversation.findUnique({
      where: { id: conversationId },
      select: { title: true },
    });
    if (conversation?.title) return `the thread "${conversation.title}"`;
    const opening = await this.db.message.findFirst({
      where: { conversationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const who = opening?.author === 'user' ? 'I' : 'you';
    const gist = (opening?.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    return `the thread ${who} started with: "${gist}"`;
  }

  /** The user's notes in a conversation since this agent last worked there: never sent to Claude before. */
  private async unsentNotes(run: Run, conversationId: number): Promise<string[]> {
    const before = await this.db.run.findFirst({
      where: { conversationId, agentId: run.agentId, id: { lt: run.id } },
      orderBy: { id: 'desc' },
      select: { createdAt: true },
    });
    const notes = await this.db.message.findMany({
      where: {
        conversationId,
        kind: 'note',
        createdAt: { gt: before?.createdAt ?? new Date(0), lte: new Date(run.createdAt) },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return notes.map((note) => `- ${note.body.replace(/\s+/g, ' ').slice(0, 800)}`);
  }

  /** The task's conversation Claude plans in: the first one still in view, else the first, else a new one. */
  async mainConversation(task: TaskRow, agentId: number): Promise<number> {
    const existing = await this.firstConversation(task.id);
    if (existing !== null) return existing;
    const made = await this.events.afterSave(
      () =>
        this.db.conversation.create({
          data: { taskId: task.id, projectId: task.projectId, agents: { create: { agentId } } },
        }),
      (row) => [conversationEvent('created', row.id, task.id)],
    );
    return made.id;
  }

  /** A task's main conversation, the old app's top level: the first still in view, else the first. */
  private async firstConversation(taskId: number): Promise<number | null> {
    const first = await this.db.conversation.findFirst({
      where: { taskId },
      orderBy: [{ isArchived: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return first?.id ?? null;
  }

  /**
   * Claude's final message goes in the run's conversation. A reply that covers several separate things may open
   * more threads with "@@ Title" lines: each becomes a conversation of the task's. In a thread, they're headings.
   */
  async post(run: Run, outcome: Outcome, { split = true } = {}): Promise<void> {
    if (run.conversationId === null || run.taskId === null) return;
    const isThread = run.conversationId !== (await this.firstConversation(run.taskId));
    const sections =
      outcome.isError || isThread || !split
        ? [{ title: null, body: outcome.text.replace(THREAD_MARK, '**$1**') }]
        : splitThreads(outcome.text);
    const kind = outcome.isError ? 'error' : 'message';
    for (const [index, section] of sections.entries()) {
      const conversationId =
        index === 0 ? run.conversationId : await this.newThread(run, section.title);
      await this.write(run, conversationId, kind, section.body || '(no response)');
    }
  }

  private async newThread(run: Run, title: string | null): Promise<number> {
    const task = await this.taskOf(run);
    const made = await this.events.afterSave(
      () =>
        this.db.conversation.create({
          data: {
            taskId: task.id,
            projectId: task.projectId,
            title,
            // Unread: it holds only Claude's message, which the user hasn't seen.
            lastReadAt: new Date(0),
            agents: { create: { agentId: run.agentId } },
          },
        }),
      (row) => [conversationEvent('created', row.id, task.id)],
    );
    return made.id;
  }

  /** As the run's agent, the user or duet-lite: who wrote it comes from here, never from what Claude says. */
  async write(by: Run | 'user' | 'system', conversationId: number, kind: string, body: string) {
    const run = typeof by === 'string' ? null : by;
    const author = typeof by === 'string' ? by : 'agent';
    const taskId = await this.db.conversation
      .findUnique({ where: { id: conversationId }, select: { taskId: true } })
      .then((found) => found?.taskId ?? null);
    await this.events.afterSave(
      () =>
        this.db.$transaction(async (tx) => {
          const now = new Date();
          const message = await tx.message.create({
            data: {
              conversationId,
              author,
              agentId: run?.agentId ?? null,
              runId: run?.id ?? null,
              kind,
              body,
              createdAt: now,
            },
          });
          await tx.conversation.update({
            where: { id: conversationId },
            // The user has read what they wrote.
            data: { lastMessageAt: now, ...(by === 'user' ? { lastReadAt: now } : {}) },
          });
          return message;
        }),
      (message): ServerEvent[] => [
        changed({
          change: 'created',
          resource: 'message',
          id: message.id,
          taskId,
          conversationId,
        }),
        conversationEvent('updated', conversationId, taskId),
      ],
    );
  }
}

const planActivity = (session: Session) =>
  session.sessionId === null ? 'Reviewing the TODO…' : 'Planning…';

function planPrompt(config: Config, task: TaskRow, sessionId: string | null): string {
  const info = infoOf(task);
  return info.isTodo
    ? prompts.planPrompt(info, apiOf(config), sessionId !== null)
    : prompts.startTaskPrompt(info);
}

/** What the user added when they asked, after the prompt, as the old app added notes. */
function withNotes(prompt: string, instructions: string | null): string {
  return instructions ? `${prompt}\n\nMy notes on this:\n${instructions}` : prompt;
}

function splitThreads(text: string): { title: string | null; body: string }[] {
  const marks = [...text.matchAll(THREAD_MARK)];
  const first = marks[0];
  if (!first) return [{ title: null, body: text.trim() }];
  const sections: { title: string | null; body: string }[] = [];
  const lead = text.slice(0, first.index).trim();
  if (lead) sections.push({ title: null, body: lead });
  marks.forEach((mark, index) => {
    const end = marks[index + 1]?.index ?? text.length;
    const heading = mark[1] ?? '';
    const body = text.slice(mark.index + mark[0].length, end).trim();
    const title = heading
      .replace(/[*_`#]+/g, '')
      .trim()
      .slice(0, TITLE_LENGTH);
    sections.push({ title, body: body || heading });
  });
  return sections.slice(0, MAX_THREADS);
}

function conversationEvent(change: 'created' | 'updated', id: number, taskId: number | null) {
  return changed({ change, resource: 'conversation', id, taskId, conversationId: id });
}

// Starting a run is extra to what the request did, so its failure goes to the server's output instead.
function report(error: unknown): void {
  process.stderr.write(
    `Couldn’t start Claude: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}
