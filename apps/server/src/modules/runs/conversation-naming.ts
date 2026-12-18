// Naming a conversation started without a title ("If left out, Claude names it"), from the user's first message
// in it: one quick call, as for a task added without a title (task-follow-ups.ts).
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { changed, type Events } from '../../http/events.ts';
import { conversationTitlePrompt } from '../../runner/conversation-prompts.ts';
import type { RunQueue } from '../../runner/runner.ts';
import { quickTitle } from './task-follow-ups.ts';
import type { SavedMessage } from './task-runs.ts';

export class ConversationNaming {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;
  private readonly queue: RunQueue;
  /** Conversations being named now, so a second message doesn't name one twice. */
  private readonly naming = new Set<number>();
  private pending: Promise<void> = Promise.resolve();

  constructor(config: Config, db: Database, events: Events, queue: RunQueue) {
    this.config = config;
    this.db = db;
    this.events = events;
    this.queue = queue;
  }

  /** The user wrote: names the conversation if it has no title yet. Never fails the request that saved it. */
  answer(message: SavedMessage): Promise<void> {
    if (message.author !== 'user' || !message.body.trim()) return Promise.resolve();
    if (this.naming.has(message.conversationId)) return Promise.resolve();
    // Taken before anything is awaited, so two messages at once can't both start naming it.
    this.naming.add(message.conversationId);
    // In the background: naming takes a few seconds, and the request has its answer already.
    const named = this.name(message)
      .catch(report)
      .finally(() => this.naming.delete(message.conversationId));
    this.pending = Promise.all([this.pending, named]).then(() => undefined);
    return Promise.resolve();
  }

  /** Waits for conversations being named. For tests. */
  named(): Promise<void> {
    return this.pending;
  }

  private async name(message: SavedMessage): Promise<void> {
    const { conversationId } = message;
    if (!(await this.needsName(conversationId))) return;
    // Closing: it stays untitled, and the next message names it.
    const cli = this.queue.quickCli();
    if (!cli) return;
    const title = await quickTitle(
      this.config,
      this.db,
      cli,
      conversationTitlePrompt(message.body),
      'conversation-title',
    );
    if (!title) return;
    await this.events.afterSave(
      // Only if it's still untitled: a title the user gave meanwhile stays.
      () =>
        this.db.conversation.updateManyAndReturn({
          where: { id: conversationId, title: null },
          data: { title },
          select: { id: true, taskId: true, meetingId: true },
        }),
      (saved) =>
        saved.map(({ id, taskId, meetingId }) =>
          changed({
            change: 'updated',
            resource: 'conversation',
            id,
            taskId,
            meetingId,
            conversationId: id,
          }),
        ),
    );
  }

  /**
   * Untitled, and not a task's first conversation: that one is the TODO's own, which the task's title names.
   */
  private async needsName(conversationId: number): Promise<boolean> {
    const conversation = await this.db.conversation.findUnique({
      where: { id: conversationId },
      select: { title: true, taskId: true },
    });
    if (!conversation || conversation.title !== null) return false;
    if (conversation.taskId === null) return true;
    const first = await this.db.conversation.findFirst({
      where: { taskId: conversation.taskId },
      // As TaskRuns picks the TODO's own conversation.
      orderBy: [{ isArchived: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return first?.id !== conversationId;
  }
}

function report(error: unknown): void {
  process.stderr.write(
    `Couldn’t name a conversation: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}
