// Task links: two related tasks, stored once and shown on both.
import type { TaskLink } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import * as repo from './tasks.repository.ts';
import type { TasksService } from './tasks.service.ts';

export class TaskLinksService {
  private readonly db: Database;
  private readonly events: Events;
  private readonly tasks: TasksService;

  constructor(db: Database, events: Events, tasks: TasksService) {
    this.db = db;
    this.events = events;
    this.tasks = tasks;
  }

  async list(taskId: number): Promise<TaskLink[]> {
    await this.tasks.mustExist(taskId);
    return (await repo.findTaskLinks(this.db, taskId)).map(toTaskLink);
  }

  async create(taskId: number, relatedTaskId: number): Promise<TaskLink> {
    await this.tasks.mustExist(taskId);
    if (relatedTaskId === taskId) {
      throw new ApiError(400, 'bad_request', 'A task can’t be linked to itself.');
    }
    await this.tasks.mustExist(relatedTaskId);
    if (await repo.findTaskLinkBetween(this.db, taskId, relatedTaskId)) throw alreadyLinked();
    const link = await this.events.afterSave(
      () => repo.createTaskLink(this.db, taskId, relatedTaskId),
      (saved) => (saved ? eventsFor('created', saved) : []),
    );
    if (!link) throw alreadyLinked();
    return toTaskLink(link);
  }

  async delete(id: number): Promise<void> {
    const link = await repo.findTaskLink(this.db, id);
    if (!link) throw new ApiError(404, 'not_found', 'That task link no longer exists.');
    await this.events.afterSave(
      () => repo.deleteTaskLink(this.db, id),
      (deleted) => eventsFor('deleted', deleted),
    );
  }
}

/** One event for each task it shows on. */
function eventsFor(
  change: 'created' | 'deleted',
  link: { id: number; taskId: number; relatedTaskId: number },
) {
  return [link.taskId, link.relatedTaskId].map((taskId) =>
    changed({ change, resource: 'task-link', id: link.id, taskId }),
  );
}

function toTaskLink(link: {
  id: number;
  taskId: number;
  relatedTaskId: number;
  createdAt: Date;
}): TaskLink {
  return {
    id: link.id,
    taskId: link.taskId,
    relatedTaskId: link.relatedTaskId,
    createdAt: link.createdAt.toISOString(),
  };
}

const alreadyLinked = () => new ApiError(409, 'conflict', 'Those tasks are already linked.');
