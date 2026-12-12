// Who is writing: always from the caller's token, never from the request body.
import type { FastifyRequest } from 'fastify';
import { ApiError } from '../../http/errors.ts';

export type Caller = FastifyRequest['caller'];

/** What a run is working on: what it may change, and who it writes as. */
export interface RunScope {
  id: number;
  agentId: number;
  taskId: number | null;
  meetingId: number | null;
  conversationId: number | null;
}

export interface Writer {
  author: 'user' | 'agent';
  agentId: number | null;
  runId: number | null;
  /** The calling run, if a run is calling. */
  run: RunScope | null;
}

const forbidden = (message: string) => new ApiError(403, 'forbidden', message);

/** The user, for the app's token, or the agent of the run whose token it is. */
export async function writerOf(
  caller: Caller,
  findRun: (id: number) => Promise<RunScope | null>,
): Promise<Writer> {
  if (caller.kind === 'app') return { author: 'user', agentId: null, runId: null, run: null };
  if (caller.kind !== 'run') throw forbidden('Only the app or a run can write here.');
  const run = await findRun(caller.runId);
  if (!run) throw forbidden('This needs the token of a running Claude run.');
  return { author: 'agent', agentId: run.agentId, runId: run.id, run };
}

/** Whether a run may write in a conversation: its own, or one of the task or meeting it's working on. */
export function isRunsConversation(
  run: RunScope,
  conversation: { id: number; taskId: number | null; meetingId: number | null },
): boolean {
  return (
    run.conversationId === conversation.id ||
    (conversation.taskId !== null && run.taskId === conversation.taskId) ||
    (conversation.meetingId !== null && run.meetingId === conversation.meetingId)
  );
}
