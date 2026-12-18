// Every call to Claude, kept apart from what it was for: the spend summary reads only this, so deleting a meeting or
// a conversation, and its runs with it, never takes back what was spent.
import type { SpendArea } from '@duet-lite/contract/types';
import type { Prisma } from '../../generated/prisma/client.ts';

/** A run as saved, as far as its spend goes. */
interface RunSpend {
  id: number;
  kind: string;
  taskId: number | null;
  meetingId: number | null;
  conversationId: number | null;
  scheduleId: number | null;
  usage: Prisma.JsonValue;
  costUsd: number | null;
  resume: Prisma.JsonValue;
  startedAt: Date | null;
  createdAt: Date;
}

/** Keeps what a run used and cost, as it now is. Call it in the transaction that saves that on the run. */
export async function keepRunSpend(db: Prisma.TransactionClient, run: RunSpend): Promise<void> {
  const used = Array.isArray(run.usage) && run.usage.length > 0;
  if (!used && run.costUsd === null) return;
  const spend = {
    kind: run.kind,
    area: areaOf(run),
    usage: run.usage ?? [],
    costUsd: run.costUsd,
    resume: run.resume ?? undefined,
    createdAt: run.startedAt ?? run.createdAt,
  };
  await db.aiCall.upsert({
    where: { runId: run.id },
    create: { runId: run.id, ...spend },
    update: spend,
  });
}

/**
 * What a run worked on. A schedule's run counts as the schedule's, though it makes a task; a meeting's or a task's
 * conversation counts as the meeting's or the task's.
 */
function areaOf(run: RunSpend): SpendArea {
  if (run.kind === 'calendar-sync') return 'calendar';
  if (run.scheduleId !== null) return 'schedules';
  if (run.meetingId !== null) return 'meetings';
  if (run.taskId !== null) return 'tasks';
  return run.conversationId !== null ? 'conversations' : 'tasks';
}
