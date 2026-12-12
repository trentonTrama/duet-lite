// Messages: who wrote one comes from the caller's token, never the body. Mentions use agents' handles.
import type { Message, MessageCreate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { conversationsRepository } from './conversations.repository.ts';
import { messagesRepository } from './messages.repository.ts';
import { isRunsConversation, writerOf, type Caller } from './writer.ts';

interface MessageRow {
  id: number;
  conversationId: number;
  author: string;
  agentId: number | null;
  runId: number | null;
  kind: string;
  body: string;
  createdAt: Date;
}

interface Owner {
  id: number;
  taskId: number | null;
  meetingId: number | null;
}

/** `@handle`, as an agent's handle is written, and not inside an email address or a longer word. */
const MENTION = /(?<![\w@.-])@([a-z][a-z0-9-]{1,29})(?![a-z0-9-])/g;

const notFound = (what: string) => new ApiError(404, 'not_found', `There is no such ${what}.`);

function toMessage(row: MessageRow): Message {
  const { id, conversationId, author, agentId, runId, kind, body, createdAt } = row;
  const message = { id, conversationId, author, agentId, runId, kind, body };
  return { ...message, createdAt: createdAt.toISOString() } as Message;
}

/** A message's event, and its conversation's: the snippet and latest-message time change with it. */
const eventsOf = (change: 'created' | 'deleted', id: number, owner: Owner) => {
  const about = { taskId: owner.taskId, meetingId: owner.meetingId, conversationId: owner.id };
  return [
    changed({ change, resource: 'message', id, ...about }),
    changed({ change: 'updated', resource: 'conversation', id: owner.id, ...about }),
  ];
};

/** The handles a message mentions, each once, in the order they come. */
export function mentionsIn(body: string): string[] {
  return [...new Set(Array.from(body.matchAll(MENTION), (match) => match[1] ?? ''))];
}

/**
 * The agents that should answer a message, for the runner: those it mentions, or else the conversation's first.
 * Only the user's `message`s are answered, so agents can't set each other off without end. A turned-off agent
 * never answers, and nobody does when Claude is off for the conversation's task.
 */
export async function whoAnswers(
  db: Database,
  message: { conversationId: number; author: string; kind: string; body: string },
): Promise<number[]> {
  if (message.author !== 'user' || message.kind !== 'message') return [];
  const conversation = await messagesRepository(db).answerers(message.conversationId);
  if (!conversation || conversation.task?.isClaudeEnabled === false) return [];
  const agents = conversation.agents.map(({ agent }) => agent).filter((agent) => agent.isEnabled);
  const mentioned = new Set(mentionsIn(message.body));
  const answering = agents.filter(({ handle }) => mentioned.has(handle));
  const chosen = answering.length > 0 ? answering : agents.slice(0, 1);
  return chosen.map(({ id }) => id);
}

export function messagesService(db: Database, events: Events) {
  const repo = messagesRepository(db);
  const conversations = conversationsRepository(db);

  async function conversation(id: number) {
    const found = await conversations.find(id);
    if (!found) throw notFound('conversation');
    return found;
  }

  /** The message, if its conversation is one that can be seen. */
  async function find(id: number) {
    const row = await repo.find(id);
    if (!row || !(await conversations.find(row.conversationId))) throw notFound('message');
    return row;
  }

  return {
    async list(conversationId: number): Promise<Message[]> {
      await conversation(conversationId);
      return (await repo.list(conversationId)).map(toMessage);
    },

    get: async (id: number): Promise<Message> => toMessage(await find(id)),

    async create(caller: Caller, conversationId: number, input: MessageCreate): Promise<Message> {
      const owner = await conversation(conversationId);
      const writer = await writerOf(caller, (id) => conversations.findRun(id));
      // A run writes only where it's working: its own conversation, or one of its task's or meeting's.
      if (writer.run && !isRunsConversation(writer.run, owner)) {
        throw new ApiError(403, 'forbidden', 'A run can only write in its own conversations.');
      }
      if (input.body.trim() === '') {
        throw new ApiError(400, 'bad_request', 'A message can’t be blank.');
      }
      const created = await events.afterSave(
        () =>
          repo.create({
            conversationId,
            author: writer.author,
            agentId: writer.agentId,
            runId: writer.runId,
            kind: input.kind ?? 'message',
            body: input.body,
          }),
        (created) => eventsOf('created', created.id, created.conversation),
      );
      return toMessage(created);
    },

    async remove(id: number): Promise<void> {
      const { conversation: owner } = await find(id);
      await events.afterSave(
        async () => {
          try {
            await repo.remove(id);
          } catch (error) {
            // Deleted meanwhile: the same as never there.
            if (error instanceof Error && 'code' in error && error.code === 'P2025') {
              throw notFound('message');
            }
            throw error;
          }
        },
        () => eventsOf('deleted', id, owner),
      );
    },
  };
}
