// The only place runs are read from or written to the database.
import type {
  ModelUsage,
  Run,
  RunEnvironment,
  RunKind,
  RunResume,
  RunStatus,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { Prisma, type Run as RunRow } from '../../generated/prisma/client.ts';
import type { CliTotals } from '../../runner/usage.ts';

/** What a new run needs. Everything else starts empty, and the run starts `queued`. */
export interface NewRun {
  agentId: number;
  kind: RunKind;
  taskId?: number | null;
  meetingId?: number | null;
  conversationId?: number | null;
  scheduleId?: number | null;
  promptId?: number | null;
  approvalId?: number | null;
  trigger?: Run['trigger'];
  instructions?: string | null;
}

/** What the runner changes as a run goes on. */
export type RunChange = Partial<
  Pick<
    Run,
    | 'status'
    | 'activity'
    | 'sessionId'
    | 'contextTokens'
    | 'costUsd'
    | 'usage'
    | 'resume'
    | 'error'
    | 'environment'
    | 'changedDocumentIds'
  > & {
    startedAt: Date | null;
    finishedAt: Date | null;
    logPath: string | null;
    cliTotals: CliTotals | null;
  }
>;

export type RunFilter = Partial<
  Pick<RunRow, 'taskId' | 'meetingId' | 'conversationId' | 'scheduleId'> & { status: RunStatus }
>;

export function toRun(row: RunRow): Run {
  return {
    id: row.id,
    agentId: row.agentId,
    taskId: row.taskId,
    meetingId: row.meetingId,
    conversationId: row.conversationId,
    scheduleId: row.scheduleId,
    promptId: row.promptId,
    approvalId: row.approvalId,
    kind: row.kind as RunKind,
    status: row.status as RunStatus,
    trigger: row.trigger as Run['trigger'],
    instructions: row.instructions,
    activity: row.activity,
    sessionId: row.sessionId,
    contextTokens: row.contextTokens,
    costUsd: row.costUsd,
    usage: Array.isArray(row.usage) ? (row.usage as unknown as ModelUsage[]) : [],
    resume: (row.resume as RunResume | null) ?? null,
    error: row.error,
    changedDocumentIds: Array.isArray(row.changedDocumentIds)
      ? row.changedDocumentIds.filter((id): id is number => typeof id === 'number')
      : [],
    environment: (row.environment as RunEnvironment | null) ?? null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** Also inside another module's transaction: call RunQueue.kick after it commits. */
export async function createRun(
  db: Database | Prisma.TransactionClient,
  run: NewRun,
): Promise<Run> {
  return toRun(await db.run.create({ data: { ...run } }));
}

export async function findRun(db: Database, id: number): Promise<RunRow | null> {
  return db.run.findUnique({ where: { id } });
}

/** Newest first. */
export async function listRuns(db: Database, filter: RunFilter): Promise<Run[]> {
  const rows = await db.run.findMany({
    where: filter,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map(toRun);
}

/** Waiting runs, oldest first: the order they start in. */
export async function listQueued(db: Database): Promise<RunRow[]> {
  return db.run.findMany({
    where: { status: 'queued' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

/** What a run works on, to find the runs on one task, meeting or conversation. */
export type RunsOn = { taskId: number } | { meetingId: number } | { conversationId: number };

/** Runs still waiting or running on it. */
export async function listUnfinished(db: Database, on: RunsOn): Promise<RunRow[]> {
  return db.run.findMany({
    where: { ...on, status: { in: ['queued', 'running'] } },
    orderBy: { id: 'asc' },
  });
}

export async function listRunning(db: Database): Promise<RunRow[]> {
  return db.run.findMany({ where: { status: 'running' }, orderBy: { id: 'asc' } });
}

/**
 * Changes a run only while it has one of `statuses`, so two changes racing can't both win, such as stopping a
 * run as it starts. Null if it had moved on.
 */
export async function updateRunIf(
  db: Database,
  id: number,
  statuses: readonly RunStatus[],
  change: RunChange,
): Promise<Run | null> {
  const { count } = await db.run.updateMany({
    where: { id, status: { in: [...statuses] } },
    data: dataOf(change),
  });
  return count === 0 ? null : toRun(await db.run.findUniqueOrThrow({ where: { id } }));
}

function dataOf({
  environment,
  resume,
  cliTotals,
  usage,
  ...change
}: RunChange): Prisma.RunUpdateManyMutationInput {
  return {
    ...change,
    environment: json(environment),
    resume: json(resume),
    cliTotals: json(cliTotals),
    usage,
  };
}

// Prisma needs its own marker for a JSON column set to null.
function json(value: object | null | undefined) {
  if (value === undefined) return undefined;
  return value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}

/** What the session's last run to report it said the session had used, for a run that carries it on. */
export async function recentCliTotals(
  db: Database,
  sessionId: string,
  beforeRunId: number,
): Promise<CliTotals[]> {
  const rows = await db.run.findMany({
    where: { sessionId, id: { lt: beforeRunId }, cliTotals: { not: Prisma.DbNull } },
    orderBy: { id: 'desc' },
    take: 3,
    select: { cliTotals: true },
  });
  return rows.map((row) => row.cliTotals as unknown as CliTotals);
}

/** Whether what a run list is under exists. A deleted task counts as gone. */
export async function parentExists(
  db: Database,
  parent: 'task' | 'meeting' | 'conversation' | 'schedule',
  id: number,
): Promise<boolean> {
  const where = { id };
  switch (parent) {
    case 'task':
      return (await db.task.count({ where: { id, deletedAt: null } })) > 0;
    case 'meeting':
      return (await db.meeting.count({ where })) > 0;
    case 'conversation':
      return (await db.conversation.count({ where })) > 0;
    case 'schedule':
      return (await db.schedule.count({ where })) > 0;
  }
}

/** Runs that started since `since` (or ever), with what they used, for the spend summary. */
export async function listStartedSince(db: Database, since: Date | null) {
  return db.run.findMany({
    where: { startedAt: since ? { gte: since } : { not: null } },
    select: {
      kind: true,
      taskId: true,
      meetingId: true,
      conversationId: true,
      scheduleId: true,
      costUsd: true,
      usage: true,
      resume: true,
      startedAt: true,
    },
  });
}
