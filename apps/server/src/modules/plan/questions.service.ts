// What Claude needs to ask about a task. Claude asks; only the user answers or dismisses.
import type {
  Question,
  QuestionCreate,
  QuestionStatus,
  QuestionUpdate,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { TasksService } from '../tasks/tasks.service.ts';
import * as repo from './plan.repository.ts';

type Row = NonNullable<Awaited<ReturnType<typeof repo.findQuestion>>>;

export class QuestionsService {
  private readonly db: Database;
  private readonly events: Events;
  private readonly tasks: TasksService;

  constructor(db: Database, events: Events, tasks: TasksService) {
    this.db = db;
    this.events = events;
    this.tasks = tasks;
  }

  async list(status?: QuestionStatus): Promise<Question[]> {
    return (await repo.findQuestions(this.db, status ? { status } : {})).map(toQuestion);
  }

  async listForTask(taskId: number): Promise<Question[]> {
    await this.tasks.mustExist(taskId);
    return (await repo.findQuestions(this.db, { taskId })).map(toQuestion);
  }

  async get(id: number): Promise<Question> {
    return toQuestion(await this.find(id));
  }

  async create(taskId: number, body: QuestionCreate): Promise<Question> {
    await this.tasks.mustExist(taskId);
    const text = body.text.trim();
    if (!text) throw badRequest('Write the question.');
    const options = (body.options ?? []).map((option) => option.trim()).filter(Boolean);
    const question = await this.events.afterSave(
      () => repo.createQuestion(this.db, { taskId, text, options }),
      (saved) => eventsFor('created', saved),
    );
    return toQuestion(question);
  }

  async update(id: number, body: QuestionUpdate): Promise<Question> {
    const before = await this.find(id);
    // An answer on its own answers it.
    const status = body.status ?? (body.answer?.trim() ? 'answered' : before.status);
    // Reopened, it's asked again: the old answer goes unless a new one comes with it.
    const kept = status === 'open' ? null : before.answer;
    const answer = body.answer === undefined ? kept : body.answer?.trim() || null;
    if (status === 'answered' && !answer) throw badRequest('Write the answer.');
    const question = await this.events.afterSave(
      () => repo.unlessGone(() => repo.updateQuestion(this.db, id, { status, answer })),
      (saved) => (saved ? eventsFor('updated', saved) : []),
    );
    if (!question) throw gone();
    return toQuestion(question);
  }

  async delete(id: number): Promise<void> {
    await this.find(id);
    const deleted = await this.events.afterSave(
      () => repo.unlessGone(() => repo.deleteQuestion(this.db, id)),
      (question) => (question ? eventsFor('deleted', question) : []),
    );
    if (!deleted) throw gone();
  }

  private async find(id: number): Promise<Row> {
    const question = await repo.findQuestion(this.db, id);
    if (!question) throw gone();
    return question;
  }
}

// The task's count of open questions changes too.
function eventsFor(change: 'created' | 'updated' | 'deleted', { id, taskId }: Row) {
  return [
    changed({ change, resource: 'question', id, taskId }),
    changed({ change: 'updated', resource: 'task', id: taskId, taskId }),
  ];
}

function toQuestion(row: Row): Question {
  return {
    id: row.id,
    taskId: row.taskId,
    text: row.text,
    options: Array.isArray(row.options) ? row.options.filter((o) => typeof o === 'string') : [],
    status: row.status as QuestionStatus,
    answer: row.answer,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const gone = () => new ApiError(404, 'not_found', 'That question no longer exists.');
const badRequest = (message: string) => new ApiError(400, 'bad_request', message);
