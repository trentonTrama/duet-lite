// What a run may change: safety rule 3 in #13. Protected: a human reviews every change (CLAUDE.md).
//
// The guard decides which operations a run's token may call at all (`x-duet-caller: run`). This decides what
// those calls may change: only the task, meeting or conversation the run works on, and what belongs to it. A tag
// on a conversation only lets a run read. Adding a task and saving a memory are allowed wherever it works,
// so they don't come here. An agent's own instructions can't widen any of it: the scope comes from the run's
// record, found from its token, never from the request.
//
// Every service whose operation a run may call checks with mayChange before saving, with the task, meeting and
// conversation that what's being changed belongs to: a plan step's task, an agenda item's meeting, and so on.
import type { FastifyRequest } from 'fastify';
import type { Database } from '../db/database.ts';
import { ApiError } from './errors.ts';

/**
 * What a change belongs to. Leave out what it doesn't belong to: any one id matching the run's is enough, so an
 * extra id widens what a run may change. A task that came out of a conversation doesn't belong to it.
 */
export interface Owner {
  taskId?: number | null;
  meetingId?: number | null;
  conversationId?: number | null;
}

/**
 * Throws 403 unless the caller may change something that belongs to `owner`. The app may change anything; a run
 * only what belongs to its own task, meeting or conversation.
 */
export async function mayChange(
  db: Database,
  caller: FastifyRequest['caller'],
  owner: Owner,
): Promise<void> {
  if (caller.kind === 'app') return;
  if (caller.kind === 'run') {
    const run = await db.run.findUnique({
      where: { id: caller.runId },
      select: { status: true, taskId: true, meetingId: true, conversationId: true },
    });
    // A token outlives its run only by a moment, but even then, it changes nothing.
    if (run?.status === 'running' && isWithin(run, owner)) return;
  }
  throw new ApiError(
    403,
    'forbidden',
    'A run may only change the task, meeting or conversation it is working on.',
  );
}

/** Whether `owner` is the run's own, matching on every id it names. */
function isWithin(
  run: { taskId: number | null; meetingId: number | null; conversationId: number | null },
  owner: Owner,
): boolean {
  const named = (['taskId', 'meetingId', 'conversationId'] as const).filter(
    (key) => owner[key] !== undefined && owner[key] !== null,
  );
  // Something that belongs to nothing, such as a new project, isn't a run's to change.
  if (named.length === 0) return false;
  // Belongs to the run's task, meeting or conversation: any one of them is enough, since a conversation in a task
  // is the task's, and a run on a task answers in its conversations.
  return named.some((key) => run[key] !== null && run[key] === owner[key]);
}
