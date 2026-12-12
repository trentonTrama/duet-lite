// A task's plan: its steps, in order. This only records the plan; starting Claude on a step is a conversation.
import type { PlanStep, PlanStepCreate, PlanStepUpdate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { TasksService } from '../tasks/tasks.service.ts';
import * as repo from './plan.repository.ts';

type Row = NonNullable<Awaited<ReturnType<typeof repo.findPlanStep>>>;

export class PlanStepsService {
  private readonly db: Database;
  private readonly events: Events;
  private readonly tasks: TasksService;

  constructor(db: Database, events: Events, tasks: TasksService) {
    this.db = db;
    this.events = events;
    this.tasks = tasks;
  }

  async list(taskId: number): Promise<PlanStep[]> {
    await this.tasks.mustExist(taskId);
    return (await repo.findPlanSteps(this.db, taskId)).map(toPlanStep);
  }

  async get(id: number): Promise<PlanStep> {
    return toPlanStep(await this.find(id));
  }

  async create(taskId: number, body: PlanStepCreate): Promise<PlanStep> {
    await this.tasks.mustExist(taskId);
    const title = body.title.trim();
    if (!title) throw badRequest('Give the step a title.');
    await this.checkConversation(body.conversationId, taskId);
    const { position, ...fields } = body;
    const id = await this.events.afterSave(
      () => repo.createPlanStep(this.db, taskId, position, { ...fields, title }),
      (saved) => eventsFor('created', saved, taskId),
    );
    return this.get(id);
  }

  async update(id: number, body: PlanStepUpdate): Promise<PlanStep> {
    const before = await this.find(id);
    if (body.title !== undefined && !body.title.trim()) throw badRequest('Give the step a title.');
    await this.checkConversation(body.conversationId, before.taskId);
    // Only the fields the spec allows: the validator refused anything else, and this keeps `taskId` out.
    const { position, title, notes, assignee, isDone, waitingOn, conversationId } = body;
    const step = await this.events.afterSave(
      () =>
        repo.unlessGone(() =>
          repo.updatePlanStep(this.db, id, position, {
            title: title?.trim(),
            notes,
            assignee,
            isDone,
            waitingOn,
            conversationId,
          }),
        ),
      (saved) => (saved ? eventsFor('updated', saved.id, saved.taskId) : []),
    );
    if (!step) throw gone();
    return this.get(step.id);
  }

  async delete(id: number): Promise<void> {
    await this.find(id);
    const deleted = await this.events.afterSave(
      () => repo.unlessGone(() => repo.deletePlanStep(this.db, id)),
      (step) => (step ? eventsFor('deleted', step.id, step.taskId) : []),
    );
    if (!deleted) throw gone();
  }

  private async find(id: number): Promise<Row> {
    const step = await repo.findPlanStep(this.db, id);
    if (!step) throw gone();
    return step;
  }

  /** A step is discussed in one of its own task's conversations. */
  private async checkConversation(id: number | null | undefined, taskId: number): Promise<void> {
    if (id == null) return;
    const conversation = await repo.findConversationTask(this.db, id);
    if (!conversation) throw badRequest('That conversation no longer exists.');
    if (conversation.taskId !== taskId)
      throw badRequest('That conversation is about another task.');
  }
}

// The task's counts change with its plan, so it's told too.
function eventsFor(change: 'created' | 'updated' | 'deleted', id: number, taskId: number) {
  return [
    changed({ change, resource: 'plan-step', id, taskId }),
    changed({ change: 'updated', resource: 'task', id: taskId, taskId }),
  ];
}

function toPlanStep(row: Row): PlanStep {
  return {
    id: row.id,
    taskId: row.taskId,
    title: row.title,
    notes: row.notes,
    assignee: row.assignee as PlanStep['assignee'],
    position: row.position,
    isDone: row.isDone,
    waitingOn: row.waitingOn,
    conversationId: row.conversationId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const gone = () => new ApiError(404, 'not_found', 'That plan step no longer exists.');
const badRequest = (message: string) => new ApiError(400, 'bad_request', message);
