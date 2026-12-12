// The only place agents touch the database.
import type { Database } from '../../db/database.ts';

/** Claude itself: the agent every copy of duet-lite starts with, which can't be deleted. */
const CLAUDE = {
  handle: 'claude',
  name: 'Claude',
  description: 'Does the work on tasks and meetings.',
  isBuiltIn: true,
} as const;

const FIELDS = {
  id: true,
  handle: true,
  name: true,
  description: true,
  instructions: true,
  isEnabled: true,
  isBuiltIn: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface AgentFields {
  handle?: string;
  name?: string;
  description?: string;
  instructions?: string;
  isEnabled?: boolean;
}

export function agentsRepository(db: Database) {
  return {
    list() {
      return db.agent.findMany({ orderBy: { id: 'asc' }, select: FIELDS });
    },

    find(id: number) {
      return db.agent.findUnique({ where: { id }, select: FIELDS });
    },

    /** Whether another agent already has this handle. */
    async isHandleTaken(handle: string, exceptId?: number): Promise<boolean> {
      const found = await db.agent.findUnique({ where: { handle }, select: { id: true } });
      return found !== null && found.id !== exceptId;
    },

    create(fields: AgentFields & { handle: string; name: string }) {
      return db.agent.create({ data: fields, select: FIELDS });
    },

    update(id: number, fields: AgentFields) {
      return db.agent.update({ where: { id }, data: fields, select: FIELDS });
    },

    /** Whether it has written a message or done a run: then it's kept, and can only be turned off. */
    async hasWork(id: number): Promise<boolean> {
      const [messages, runs] = await Promise.all([
        db.message.count({ where: { agentId: id } }),
        db.run.count({ where: { agentId: id } }),
      ]);
      return messages + runs > 0;
    },

    /** Deletes it, which takes it out of its conversations, and says which those were. */
    remove(id: number) {
      return db.$transaction(async (tx) => {
        const conversations = await tx.conversation.findMany({
          where: { agents: { some: { agentId: id } } },
          orderBy: { id: 'asc' },
          select: { id: true, taskId: true, meetingId: true },
        });
        await tx.agent.delete({ where: { id } });
        return conversations;
      });
    },

    /** Claude's id, adding Claude first if it isn't there yet. */
    async claudeId(): Promise<number> {
      const found = await db.agent.findFirst({
        where: { isBuiltIn: true },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      if (found) return found.id;
      // By handle: an agent the user already called `claude` becomes Claude rather than clashing with it.
      const upsert = () =>
        db.agent.upsert({
          where: { handle: CLAUDE.handle },
          create: CLAUDE,
          update: { isBuiltIn: true },
          select: { id: true },
        });
      try {
        return (await upsert()).id;
      } catch (error) {
        // Two requests adding Claude at once: the one that lost finds it there now.
        if (error instanceof Error && 'code' in error && error.code === 'P2002') {
          return (await upsert()).id;
        }
        throw error;
      }
    },
  };
}
