// The only place tasks and task links touch the database. A deleted task keeps its row, with `deletedAt` set, so
// its id is never reused: everything here leaves those rows out.
import type { Database } from '../../db/database.ts';
import { Prisma } from '../../generated/prisma/client.ts';

/** What a task's response is worked out from: its row, and enough of what belongs to it to count. */
const TASK_SHAPE = {
  conversations: {
    select: {
      lastReadAt: true,
      lastMessageAt: true,
      messages: {
        where: { author: 'agent' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { body: true, createdAt: true },
      },
    },
  },
  planSteps: { select: { isDone: true } },
  runs: { where: { status: 'running' }, orderBy: { id: 'desc' }, take: 1, select: { id: true } },
  _count: {
    select: {
      documents: true,
      questions: { where: { status: 'open' } },
      approvals: { where: { status: 'pending' } },
    },
  },
} satisfies Prisma.TaskInclude;

export type TaskRow = Prisma.TaskGetPayload<{ include: typeof TASK_SHAPE }> & {
  lastRunStatus: string | null;
};

const LIVE = { deletedAt: null } as const;

export type TaskFilter = Pick<
  Prisma.TaskWhereInput,
  'status' | 'projectId' | 'parentId' | 'conversationId' | 'scheduleId'
>;

export async function findTasks(db: Database, filter: TaskFilter = {}): Promise<TaskRow[]> {
  const tasks = await db.task.findMany({
    where: { ...filter, ...LIVE },
    include: TASK_SHAPE,
    orderBy: { id: 'asc' },
  });
  return withLastRunStatus(db, tasks);
}

export async function findTask(db: Database, id: number): Promise<TaskRow | null> {
  const task = await db.task.findFirst({ where: { id, ...LIVE }, include: TASK_SHAPE });
  const [found] = task ? await withLastRunStatus(db, [task]) : [];
  return found ?? null;
}

// Prisma can't include the same relation twice, so the latest run of each task, whatever its status, is a
// second query.
async function withLastRunStatus<T extends { id: number }>(
  db: Database,
  tasks: T[],
): Promise<(T & { lastRunStatus: string | null })[]> {
  if (tasks.length === 0) return [];
  const runs = await db.run.findMany({
    where: { taskId: { in: tasks.map((task) => task.id) } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    // One per task, the newest: a task's history of runs only grows.
    distinct: ['taskId'],
    select: { taskId: true, status: true },
  });
  const latest = new Map<number, string>();
  for (const { taskId, status } of runs) {
    if (taskId !== null && !latest.has(taskId)) latest.set(taskId, status);
  }
  return tasks.map((task) => ({ ...task, lastRunStatus: latest.get(task.id) ?? null }));
}

/** The few columns the rules need, for a task that hasn't been deleted. */
export function findTaskBasics(db: Database, id: number) {
  return db.task.findFirst({
    where: { id, ...LIVE },
    select: { id: true, parentId: true, _count: { select: { subtasks: { where: LIVE } } } },
  });
}

export function createTask(db: Database, data: Prisma.TaskUncheckedCreateInput) {
  return db.task.create({ data, select: { id: true } });
}

/** Null if the task was deleted meanwhile. */
export async function updateTask(
  db: Prisma.TransactionClient,
  id: number,
  data: Prisma.TaskUncheckedUpdateInput,
) {
  const where = { id, ...LIVE };
  // An update with nothing to set matches no row, so that case only checks the task is there.
  const count =
    Object.keys(data).length === 0
      ? await db.task.count({ where })
      : (await db.task.updateMany({ where, data })).count;
  return count === 1 ? { id } : null;
}

/** Marks every conversation of a task read, or the latest one unread. Returns the ones it changed. */
export async function markTaskRead(
  db: Prisma.TransactionClient,
  taskId: number,
  isUnread: boolean,
) {
  if (!isUnread) {
    const unread = await db.conversation.findMany({
      where: { taskId },
      select: { id: true, lastReadAt: true, lastMessageAt: true },
    });
    const ids = unread
      .filter((conversation) => conversation.lastMessageAt > conversation.lastReadAt)
      .map((conversation) => conversation.id);
    await db.conversation.updateMany({
      where: { id: { in: ids } },
      data: { lastReadAt: new Date() },
    });
    return ids;
  }
  const latest = await db.conversation.findFirst({
    // Unread needs something to read.
    where: { taskId, messages: { some: {} } },
    orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
    select: { id: true, lastMessageAt: true },
  });
  if (!latest) return [];
  // Unread means a message is newer than when it was last read.
  await db.conversation.update({
    where: { id: latest.id },
    data: { lastReadAt: new Date(latest.lastMessageAt.getTime() - 1) },
  });
  return [latest.id];
}

/** Whether each thing a task can point to exists. */
export async function existing(
  db: Database,
  ids: { projectId?: number; conversationId?: number; scheduleId?: number },
) {
  const [project, conversation, schedule] = await Promise.all([
    ids.projectId === undefined ? null : db.project.findUnique({ where: { id: ids.projectId } }),
    ids.conversationId === undefined
      ? null
      : db.conversation.findUnique({ where: { id: ids.conversationId } }),
    ids.scheduleId === undefined ? null : db.schedule.findUnique({ where: { id: ids.scheduleId } }),
  ]);
  return { project, conversation, schedule };
}

export function findPrompt(db: Database, id: number) {
  return db.prompt.findUnique({
    where: { id },
    select: { title: true, instructions: true, cwd: true },
  });
}

export function findProjectCwd(db: Database, id: number) {
  return db.project.findUnique({ where: { id }, select: { cwd: true } });
}

/** What a run is working on, to decide whether a task it adds starts with Claude on. */
export function findRunContext(db: Database, runId: number) {
  return db.run.findUnique({
    where: { id: runId },
    select: {
      taskId: true,
      meetingId: true,
      conversationId: true,
      task: { select: { parentId: true } },
    },
  });
}

export function countSubtasks(db: Database, parentId: number) {
  return db.task.count({ where: { parentId, ...LIVE } });
}

export function countConversationTasks(db: Database, conversationId: number) {
  return db.task.count({ where: { conversationId, ...LIVE } });
}

/** Tasks the meeting's action items have. Claude adds the task first, then the action item. */
export function countMeetingTasks(db: Database, meetingId: number) {
  return db.task.count({
    where: { ...LIVE, actionItems: { some: { agenda: { meetingId } } } },
  });
}

/**
 * Deletes a task: hides its row and deletes what belongs to it, in one transaction. Tasks inside it become
 * top-level, and action items lose their task. Returns what changed, and the folders whose files go to the trash.
 */
export function deleteTask(db: Database, id: number, now: Date) {
  return db.$transaction(async (tx) => {
    const conversations = await tx.conversation.findMany({
      where: { taskId: id },
      select: { id: true },
    });
    const conversationIds = conversations.map((conversation) => conversation.id);
    const documents = await tx.document.findMany({
      where: { OR: [{ taskId: id }, { conversationId: { in: conversationIds } }] },
      select: { id: true },
    });
    const subtasks = await tx.task.findMany({
      where: { parentId: id, ...LIVE },
      select: { id: true },
    });
    const actionItems = await tx.actionItem.findMany({
      where: { taskId: id },
      select: { id: true, agenda: { select: { meetingId: true } } },
    });

    // A tag names a resource by kind and id, so it can't go with it on its own.
    await tx.conversationTag.deleteMany({
      where: {
        OR: [
          { resource: 'task', resourceId: id },
          { resource: 'document', resourceId: { in: documents.map((document) => document.id) } },
        ],
      },
    });
    await tx.approval.deleteMany({ where: { taskId: id } });
    await tx.run.deleteMany({ where: { taskId: id } });
    // Its conversations take their messages, documents and the rest with them.
    await tx.conversation.deleteMany({ where: { id: { in: conversationIds } } });
    await tx.document.deleteMany({ where: { taskId: id } });
    await tx.planStep.deleteMany({ where: { taskId: id } });
    await tx.question.deleteMany({ where: { taskId: id } });
    const links = await tx.taskLink.findMany({
      where: { OR: [{ taskId: id }, { relatedTaskId: id }] },
    });
    await tx.taskLink.deleteMany({ where: { id: { in: links.map((link) => link.id) } } });
    await tx.task.updateMany({ where: { parentId: id }, data: { parentId: null } });
    await tx.actionItem.updateMany({ where: { taskId: id }, data: { taskId: null } });
    await tx.task.update({ where: { id }, data: { deletedAt: now } });
    return { conversationIds, subtasks, actionItems, links };
  });
}

// Task links

export function findTaskLinks(db: Database, taskId: number) {
  return db.taskLink.findMany({
    where: { OR: [{ taskId }, { relatedTaskId: taskId }] },
    orderBy: { id: 'asc' },
  });
}

export function findTaskLinkBetween(db: Database, a: number, b: number) {
  return db.taskLink.findFirst({
    where: {
      OR: [
        { taskId: a, relatedTaskId: b },
        { taskId: b, relatedTaskId: a },
      ],
    },
  });
}

export function findTaskLink(db: Database, id: number) {
  return db.taskLink.findUnique({ where: { id } });
}

/** The new link, or null if the same one was just added: the unique key catches two requests at once. */
export async function createTaskLink(db: Database, taskId: number, relatedTaskId: number) {
  try {
    return await db.taskLink.create({ data: { taskId, relatedTaskId } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      return null;
    throw error;
  }
}

export function deleteTaskLink(db: Database, id: number) {
  return db.taskLink.delete({ where: { id } });
}
