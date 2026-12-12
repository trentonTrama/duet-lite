// The only place agents touch the database.
import type { Database } from '../../db/database.ts';

/** Claude itself: the agent every copy of duet-lite starts with, which can't be deleted. */
const CLAUDE = {
  handle: 'claude',
  name: 'Claude',
  description: 'Does the work on tasks and meetings.',
  isBuiltIn: true,
} as const;

export function agentsRepository(db: Database) {
  return {
    /** Claude's id, adding Claude first if it isn't there yet. */
    async claudeId(): Promise<number> {
      const found = await db.agent.findFirst({
        where: { isBuiltIn: true },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      if (found) return found.id;
      // By handle: an agent the user already called `claude` becomes Claude rather than clashing with it.
      const claude = await db.agent.upsert({
        where: { handle: CLAUDE.handle },
        create: CLAUDE,
        update: { isBuiltIn: true },
        select: { id: true },
      });
      return claude.id;
    },
  };
}
