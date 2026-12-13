// The rules for tasks: what a new one starts as, what may change, and what deleting takes with it.
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import type {
  RunStatus,
  Task,
  TaskCreate,
  TaskStatus,
  TaskUpdate,
} from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { tagEvents } from '../conversations/tags.service.ts';
import * as repo from './tasks.repository.ts';

/** Who is asking: the app, or a run by its id. From the caller's token, never the body. */
export type Asker = { runId: number | null };

// A run adding tasks can keep adding them. Past these, what it adds starts with Claude off (the spec's createTask).
const MAX_CLAUDE_SUBTASKS = 8;
const MAX_CLAUDE_TASKS_FROM_ONE_PLACE = 12;
const SNIPPET_LENGTH = 140;
const TITLE_LENGTH = 80;

/** What Claude's runs do as tasks come and go: the runner's. Nothing runs without one. */
export interface TaskHooks {
  /** Once a task is saved: Claude starts on it, if it should. */
  added(taskId: number): Promise<void>;
  /** Once a task is saved as done: the task it's inside hears about it. */
  closed(taskId: number): Promise<void>;
  /** Before a task is deleted: its runs stop, so none goes on working on something that's gone. */
  deleting(taskId: number): Promise<void>;
}

const noHooks: TaskHooks = {
  added: () => Promise.resolve(),
  closed: () => Promise.resolve(),
  deleting: () => Promise.resolve(),
};

export class TasksService {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;
  private readonly hooks: TaskHooks;

  constructor(config: Config, db: Database, events: Events, hooks: TaskHooks = noHooks) {
    this.config = config;
    this.db = db;
    this.events = events;
    this.hooks = hooks;
  }

  async list(filter: repo.TaskFilter = {}): Promise<Task[]> {
    return (await repo.findTasks(this.db, filter)).map(toTask);
  }

  async listUnder(parent: 'project' | 'conversation' | 'schedule', id: number): Promise<Task[]> {
    const found = await repo.existing(this.db, { [`${parent}Id`]: id });
    if (!found[parent]) throw notFound(`That ${parent} no longer exists.`);
    return this.list({ [`${parent}Id`]: id });
  }

  async listSubtasks(taskId: number): Promise<Task[]> {
    await this.mustExist(taskId);
    return this.list({ parentId: taskId });
  }

  async get(id: number): Promise<Task> {
    const task = await repo.findTask(this.db, id);
    if (!task) throw notFound('That task no longer exists.');
    return toTask(task);
  }

  async create(body: TaskCreate, asker: Asker): Promise<Task> {
    const prompt = body.promptId == null ? null : await repo.findPrompt(this.db, body.promptId);
    if (body.promptId != null && !prompt) throw badRequest('That saved prompt no longer exists.');
    const title = body.title?.trim() ?? '';
    const description = body.description?.trim() ?? '';
    if (!title && !description && !prompt) {
      throw badRequest('Give the task a title or a description.');
    }
    const parentId = body.parentId ?? (await this.runsTask(asker.runId));
    await this.checkLinks({ ...body, parentId }, null);

    const isClaudeEnabled =
      (body.isClaudeEnabled ?? true) && (await this.mayClaudeStart(asker.runId));
    // A run can't choose where Claude works: that's the user's call.
    const cwd =
      (asker.runId === null ? body.cwd : undefined) ?? (await this.defaultCwd(body, prompt));
    checkCwd(cwd);
    const named = title || (description ? '' : (prompt?.title ?? ''));
    const { id } = await this.events.afterSave(
      () =>
        repo.createTask(this.db, {
          // Until Claude names it, a title from the start of the description.
          title: named || provisionalTitle(description),
          isTitlePending: !named,
          description: prompt?.instructions
            ? [prompt.instructions, description].filter(Boolean).join('\n\n')
            : description,
          status: body.status ?? 'open',
          isClaudeEnabled,
          cwd,
          parentId,
          projectId: body.projectId ?? null,
          conversationId: body.conversationId ?? null,
          promptId: body.promptId ?? null,
        }),
      (task) => [
        changed({ change: 'created', resource: 'task', id: task.id, taskId: task.id }),
        ...(parentId === null ? [] : [taskUpdated(parentId)]),
      ],
    );
    await this.hooks.added(id);
    return this.get(id);
  }

  async update(id: number, body: TaskUpdate): Promise<Task> {
    await this.mustExist(id);
    await this.checkLinks(body, id);
    if (body.cwd !== undefined) checkCwd(body.cwd);
    const { isUnread, ...fields } = body;
    const before = await repo.findTaskBasics(this.db, id);
    const parentMoved = fields.parentId !== undefined && fields.parentId !== before?.parentId;
    const { isDoneNow } = await this.events.afterSave(
      () =>
        this.db.$transaction(async (tx) => {
          // Done now, not already: decided by the write itself, so two saves at once tell the parent once.
          const closing =
            fields.status === 'done' &&
            (
              await tx.task.updateMany({
                where: { id, status: { not: 'done' } },
                data: { status: 'done' },
              })
            ).count > 0;
          // The task's own fields only: the validator refused anything the spec doesn't allow.
          const updated = await repo.updateTask(tx, id, {
            ...pick(fields, ['title', 'description', 'status', 'isClaudeEnabled', 'cwd']),
            ...pick(fields, ['parentId', 'projectId', 'conversationId']),
            // A title the user gives is the name: Claude stops naming it.
            ...(fields.title === undefined ? {} : { isTitlePending: false }),
          });
          if (!updated) throw notFound('That task no longer exists.');
          const conversations =
            isUnread === undefined ? [] : await repo.markTaskRead(tx, id, isUnread);
          return { isDoneNow: closing, conversations };
        }),
      ({ conversations }) => [
        taskUpdated(id),
        // Moving it changes both parents' lists.
        ...(parentMoved ? [before?.parentId, fields.parentId] : [])
          .filter((parent): parent is number => parent != null)
          .map(taskUpdated),
        ...conversations.map((conversationId) =>
          changed({
            change: 'updated',
            resource: 'conversation',
            id: conversationId,
            taskId: id,
            conversationId,
          }),
        ),
      ],
    );
    if (isDoneNow) await this.hooks.closed(id);
    return this.get(id);
  }

  async delete(id: number): Promise<void> {
    await this.mustExist(id);
    await this.hooks.deleting(id);
    await this.events.afterSave(
      async () => {
        const deleted = await repo.deleteTask(this.db, id, new Date());
        this.moveFilesToTrash(id, deleted.conversationIds);
        return deleted;
      },
      ({ conversationIds, subtasks, actionItems, links, retagged }) => [
        changed({ change: 'deleted', resource: 'task', id, taskId: id }),
        ...conversationIds.map((conversationId) =>
          changed({
            change: 'deleted',
            resource: 'conversation',
            id: conversationId,
            conversationId,
          }),
        ),
        ...subtasks.map((subtask) => taskUpdated(subtask.id)),
        // The task on the other side of each link stops showing it.
        ...links.map((link) =>
          changed({
            change: 'deleted',
            resource: 'task-link',
            id: link.id,
            taskId: link.taskId === id ? link.relatedTaskId : link.taskId,
          }),
        ),
        ...actionItems.map((item) =>
          changed({
            change: 'updated',
            resource: 'action-item',
            id: item.id,
            meetingId: item.agenda.meetingId,
          }),
        ),
        ...tagEvents(retagged),
      ],
    );
  }

  /** Throws 404 unless the task exists and hasn't been deleted. */
  async mustExist(id: number): Promise<void> {
    if (!(await repo.findTaskBasics(this.db, id))) throw notFound('That task no longer exists.');
  }

  // A task's files sit in the data folder by owner. Ids are never reused, so trash/ can keep the same names.
  private moveFilesToTrash(taskId: number, conversationIds: number[]): void {
    const folders = [
      path.join('tasks', String(taskId)),
      ...conversationIds.map((id) => path.join('conversations', String(id))),
    ];
    for (const folder of folders) {
      const from = path.join(this.config.dataFolder, folder);
      if (!existsSync(from)) continue;
      const to = path.join(this.config.dataFolder, 'trash', folder);
      try {
        mkdirSync(path.dirname(to), { recursive: true });
        renameSync(from, existsSync(to) ? `${to}-${Date.now()}` : to);
      } catch (error) {
        // The task is already deleted, so this mustn't fail the request: the files are left where they were.
        process.stderr.write(`Couldn't move ${from} to the trash: ${String(error)}\n`);
      }
    }
  }

  /** Every id the body points to must exist, and a task is one level deep. */
  private async checkLinks(
    body: Pick<TaskCreate, 'parentId' | 'projectId' | 'conversationId'>,
    self: number | null,
  ): Promise<void> {
    const found = await repo.existing(this.db, {
      projectId: body.projectId ?? undefined,
      conversationId: body.conversationId ?? undefined,
    });
    if (body.projectId != null && !found.project)
      throw badRequest('That project no longer exists.');
    if (body.conversationId != null && !found.conversation) {
      throw badRequest('That conversation no longer exists.');
    }
    if (body.parentId == null) return;
    if (body.parentId === self) throw badRequest('A task can’t be inside itself.');
    const parent = await repo.findTaskBasics(this.db, body.parentId);
    if (!parent) throw badRequest('That parent task no longer exists.');
    if (parent.parentId !== null) {
      throw badRequest('That task is already inside another one. Tasks go one level deep.');
    }
    if (self !== null) {
      const task = await repo.findTaskBasics(this.db, self);
      if (task && task._count.subtasks > 0) {
        throw badRequest('This task has tasks inside it, so it can’t go inside another one.');
      }
    }
  }

  /**
   * Where a task a run adds goes when it doesn't say: inside the task the run works on, or that task's own parent,
   * since tasks go one level deep. So the run's limit on tasks inside its task counts everything it adds.
   */
  private async runsTask(runId: number | null): Promise<number | null> {
    if (runId === null) return null;
    const run = await repo.findRunContext(this.db, runId);
    if (run?.taskId == null) return null;
    return run.task?.parentId ?? run.taskId;
  }

  /** Whether Claude may start on a task this caller adds: a run's tasks stop at a limit, so they can't go on forever. */
  private async mayClaudeStart(runId: number | null): Promise<boolean> {
    if (runId === null) return true;
    const run = await repo.findRunContext(this.db, runId);
    if (!run) return false;
    if (run.taskId !== null) {
      if (run.task?.parentId != null) return false;
      return (await repo.countSubtasks(this.db, run.taskId)) < MAX_CLAUDE_SUBTASKS;
    }
    if (run.meetingId !== null) {
      return (
        (await repo.countMeetingTasks(this.db, run.meetingId)) < MAX_CLAUDE_TASKS_FROM_ONE_PLACE
      );
    }
    if (run.conversationId !== null) {
      return (
        (await repo.countConversationTasks(this.db, run.conversationId)) <
        MAX_CLAUDE_TASKS_FROM_ONE_PLACE
      );
    }
    return true;
  }

  private async defaultCwd(
    body: TaskCreate,
    prompt: { cwd: string | null } | null,
  ): Promise<string> {
    const project =
      body.projectId == null ? null : await repo.findProjectCwd(this.db, body.projectId);
    return prompt?.cwd ?? project?.cwd ?? this.config.defaultCwd;
  }
}

function toTask(row: repo.TaskRow): Task {
  const unreadConversations = row.conversations.filter(
    (conversation) => conversation.lastMessageAt > conversation.lastReadAt,
  ).length;
  const latest = row.conversations
    .flatMap((conversation) => conversation.messages)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return {
    id: row.id,
    title: row.title,
    isTitlePending: row.isTitlePending,
    description: row.description,
    status: row.status as TaskStatus,
    isClaudeEnabled: row.isClaudeEnabled,
    cwd: row.cwd,
    parentId: row.parentId,
    projectId: row.projectId,
    conversationId: row.conversationId,
    scheduleId: row.scheduleId,
    promptId: row.promptId,
    isUnread: unreadConversations > 0,
    snippet: latest ? snippetOf(latest.body) : null,
    activeRunId: row.runs[0]?.id ?? null,
    lastRunStatus: row.lastRunStatus as RunStatus | null,
    counts: {
      conversations: row.conversations.length,
      unreadConversations,
      documents: row._count.documents,
      planSteps: row.planSteps.length,
      planStepsDone: row.planSteps.filter((step) => step.isDone).length,
      openQuestions: row._count.questions,
      pendingApprovals: row._count.approvals,
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(),
  };
}

function snippetOf(body: string): string {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > SNIPPET_LENGTH ? `${text.slice(0, SNIPPET_LENGTH - 1).trimEnd()}…` : text;
}

function provisionalTitle(description: string): string {
  const line = description.split('\n').find((text) => text.trim()) ?? '';
  const text = line.replace(/^[#>*\-\s]+/, '').trim();
  return text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : text;
}

function checkCwd(cwd: string): void {
  if (!path.isAbsolute(cwd)) throw badRequest('The folder Claude works in must be a full path.');
}

function pick<T extends object, K extends keyof T>(object: T, keys: K[]): Partial<Pick<T, K>> {
  const picked: Partial<Pick<T, K>> = {};
  for (const key of keys) if (object[key] !== undefined) picked[key] = object[key];
  return picked;
}

function taskUpdated(id: number) {
  return changed({ change: 'updated', resource: 'task', id, taskId: id });
}

const badRequest = (message: string) => new ApiError(400, 'bad_request', message);
const notFound = (message: string) => new ApiError(404, 'not_found', message);
