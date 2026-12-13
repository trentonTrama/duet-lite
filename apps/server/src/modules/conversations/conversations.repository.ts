// The only place conversations touch the database.
import type { Database } from '../../db/database.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { deleteTags, type Retagged } from './tags.repository.ts';

const TAG_FIELDS = { resource: true, resourceId: true, section: true, quote: true } as const;

/** What a conversation is read with: enough to answer with the spec's `Conversation`. */
const WITH = {
  agents: { orderBy: [{ position: 'asc' }, { agentId: 'asc' }], select: { agentId: true } },
  tags: { orderBy: { id: 'asc' }, select: TAG_FIELDS },
  messages: {
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { body: true },
  },
  runs: { where: { status: 'running' }, orderBy: { id: 'desc' }, take: 1, select: { id: true } },
} satisfies Prisma.ConversationInclude;

export type ConversationRow = Prisma.ConversationGetPayload<{ include: typeof WITH }>;

export interface TagRow {
  resource: string;
  resourceId: number;
  section: string | null;
  quote: string | null;
}

export interface FirstMessage {
  author: string;
  agentId: number | null;
  runId: number | null;
  kind: string;
  body: string;
  createdAt: Date;
}

export interface NewConversation {
  title: string | null;
  projectId: number | null;
  taskId: number | null;
  meetingId: number | null;
  agentIds: number[];
  tags: TagRow[];
  lastReadAt: Date;
  lastMessageAt: Date;
  message: FirstMessage | null;
}

export interface ConversationChange {
  title?: string | null;
  projectId?: number | null;
  isArchived?: boolean;
  lastReadAt?: Date;
  agentIds?: number[];
  tags?: TagRow[];
}

export interface ConversationFilter {
  isArchived?: boolean;
  taskId?: number;
  meetingId?: number;
  projectId?: number;
}

/** Deleting a task only hides it, so its conversations, which go with it, are hidden too. */
const VISIBLE = {
  OR: [{ taskId: null }, { task: { deletedAt: null } }],
} satisfies Prisma.ConversationWhereInput;

const links = (agentIds: number[]) => agentIds.map((agentId, position) => ({ agentId, position }));

export function conversationsRepository(db: Database) {
  return {
    list(filter: ConversationFilter): Promise<ConversationRow[]> {
      return db.conversation.findMany({
        where: { ...filter, ...VISIBLE },
        // Latest message first; the id breaks ties, since neither database promises an order of its own.
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        include: WITH,
      });
    },

    find(id: number): Promise<ConversationRow | null> {
      return db.conversation.findFirst({ where: { id, ...VISIBLE }, include: WITH });
    },

    /** The conversation and its first message, together or not at all. */
    create({ agentIds, tags, message, ...fields }: NewConversation): Promise<{
      conversation: ConversationRow;
      messageId: number | null;
    }> {
      return db.$transaction(async (tx) => {
        const created = await tx.conversation.create({
          data: {
            ...fields,
            agents: { create: links(agentIds) },
            tags: { create: tags },
            ...(message ? { messages: { create: message } } : {}),
          },
          include: { ...WITH, messages: { ...WITH.messages, select: { id: true, body: true } } },
        });
        const { messages, ...rest } = created;
        return {
          conversation: { ...rest, messages: messages.map(({ body }) => ({ body })) },
          messageId: messages[0]?.id ?? null,
        };
      });
    },

    /** `agentIds` and `tags` replace what was there, in the same transaction as the rest. */
    update(
      id: number,
      { agentIds, tags, ...fields }: ConversationChange,
    ): Promise<ConversationRow> {
      return db.$transaction(async (tx) => {
        if (agentIds) {
          await tx.conversationAgent.deleteMany({ where: { conversationId: id } });
          await tx.conversationAgent.createMany({
            data: links(agentIds).map((link) => ({ ...link, conversationId: id })),
          });
        }
        if (tags) {
          await tx.conversationTag.deleteMany({ where: { conversationId: id } });
          await tx.conversationTag.createMany({
            data: tags.map((tag) => ({ ...tag, conversationId: id })),
          });
        }
        // Always an update, even with no fields: it moves `updatedAt` when only the agents or tags changed.
        return tx.conversation.update({ where: { id }, data: fields, include: WITH });
      });
    },

    /**
     * Deletes it with its messages, tags and documents (they cascade), and the runs that were only its own. A run
     * that also has a task or a meeting stays with that, without the conversation (the schema sets it to null).
     * Tags elsewhere on its documents can't cascade, so they're deleted here; returns the conversations that had them.
     */
    remove(id: number): Promise<Retagged[]> {
      return db.$transaction(async (tx) => {
        const documents = await tx.document.findMany({
          where: { conversationId: id },
          select: { id: true },
        });
        const retagged = await deleteTags(
          tx,
          'document',
          documents.map((document) => document.id),
        );
        await tx.run.deleteMany({ where: { conversationId: id, taskId: null, meetingId: null } });
        await tx.conversation.delete({ where: { id } });
        return retagged.filter((conversation) => conversation.id !== id);
      });
    },

    // What a conversation can belong to or point at. These modules are other workstreams' and have no services
    // here yet, so they're only read, and only for whether they exist.
    findTask(id: number) {
      return db.task.findFirst({ where: { id, deletedAt: null }, select: { projectId: true } });
    },
    findMeeting(id: number) {
      return db.meeting.findUnique({ where: { id }, select: { projectId: true } });
    },
    async isProject(id: number): Promise<boolean> {
      return (await db.project.count({ where: { id } })) > 0;
    },
    /** The ones of `ids` that are agents. */
    async existingAgents(ids: number[]): Promise<Set<number>> {
      const found = await db.agent.findMany({ where: { id: { in: ids } }, select: { id: true } });
      return new Set(found.map(({ id }) => id));
    },
    /** What a run is working on, for what it may change and who it writes as. */
    findRun(id: number) {
      return db.run.findUnique({
        where: { id },
        select: { id: true, agentId: true, taskId: true, meetingId: true, conversationId: true },
      });
    },
  };
}
