// The only place messages touch the database.
import type { Database } from '../../db/database.ts';

const FIELDS = {
  id: true,
  conversationId: true,
  author: true,
  agentId: true,
  runId: true,
  kind: true,
  title: true,
  body: true,
  createdAt: true,
} as const;

/** What a message's event names: the conversation, and what that belongs to. */
const CONVERSATION = { select: { id: true, taskId: true, meetingId: true } } as const;

export interface NewMessage {
  conversationId: number;
  author: string;
  agentId: number | null;
  runId: number | null;
  kind: string;
  title: string | null;
  body: string;
}

export function messagesRepository(db: Database) {
  return {
    list(conversationId: number) {
      // Oldest first; the id breaks ties, since neither database promises an order of its own.
      return db.message.findMany({
        where: { conversationId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: FIELDS,
      });
    },

    find(id: number) {
      return db.message.findUnique({
        where: { id },
        select: { ...FIELDS, conversation: CONVERSATION },
      });
    },

    /** The message, and the conversation's latest-message time, together. The user has read their own. */
    create(message: NewMessage) {
      return db.$transaction(async (tx) => {
        const now = new Date();
        const created = await tx.message.create({
          data: { ...message, createdAt: now },
          select: { ...FIELDS, conversation: CONVERSATION },
        });
        await tx.conversation.update({
          where: { id: message.conversationId },
          data: { lastMessageAt: now, ...(message.author === 'user' ? { lastReadAt: now } : {}) },
        });
        return created;
      });
    },

    async remove(id: number): Promise<void> {
      await db.message.delete({ where: { id } });
    },

    /** The conversation's agents in order, with what a mention needs, and whether Claude is on for its task. */
    answerers(conversationId: number) {
      // Not a deleted task's: those conversations are hidden, and nobody answers there.
      return db.conversation.findFirst({
        where: { id: conversationId, OR: [{ taskId: null }, { task: { deletedAt: null } }] },
        select: {
          task: { select: { isClaudeEnabled: true } },
          agents: {
            orderBy: [{ position: 'asc' }, { agentId: 'asc' }],
            select: { agent: { select: { id: true, handle: true, isEnabled: true } } },
          },
        },
      });
    },
  };
}
