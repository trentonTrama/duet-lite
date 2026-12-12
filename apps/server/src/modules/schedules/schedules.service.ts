// Schedules: prompts that run on their own, on a cron. Their history is their runs.
import type {
  CronPreview,
  Schedule,
  ScheduleCreate,
  ScheduleUpdate,
} from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Schedule as Row } from '../../generated/prisma/client.ts';
import { existingFolder } from '../projects/folders.ts';
import { readCron } from './cron.ts';

export async function listSchedules(db: Database): Promise<Schedule[]> {
  const now = new Date();
  return (await db.schedule.findMany({ orderBy: { id: 'asc' } })).map((row) =>
    toSchedule(row, now),
  );
}

export async function getSchedule(db: Database, id: number): Promise<Schedule> {
  return toSchedule(await findSchedule(db, id), new Date());
}

export async function createSchedule(
  config: Config,
  db: Database,
  events: Events,
  input: ScheduleCreate,
  now = new Date(),
): Promise<Schedule> {
  const cron = validCron(input.cron, now);
  const isEnabled = input.isEnabled ?? true;
  const data = {
    title: required(input.title, 'Give the schedule a title.'),
    instructions: asWritten(input.instructions, 'Say what Claude should do.'),
    cron,
    conversationId: await existingConversation(db, input.conversationId ?? null),
    cwd: workingFolder(config, input.cwd),
    isEnabled,
    nextRunAt: isEnabled ? firstRun(cron, now) : null,
  };
  const row = await events.afterSave(
    () => db.schedule.create({ data }),
    (saved) => [scheduleEvent('created', saved)],
  );
  return toSchedule(row, now);
}

export async function updateSchedule(
  config: Config,
  db: Database,
  events: Events,
  id: number,
  change: ScheduleUpdate,
  now = new Date(),
): Promise<Schedule> {
  const current = await findSchedule(db, id);
  const cron = change.cron === undefined ? current.cron : validCron(change.cron, now);
  const isEnabled = change.isEnabled ?? current.isEnabled;
  // New timing, or turned on, counts from now: no catch-up for times that passed while it was off.
  const isRetimed =
    change.cron !== undefined ||
    (change.isEnabled !== undefined && isEnabled !== current.isEnabled);
  const data = {
    title:
      change.title === undefined ? undefined : required(change.title, 'Give the schedule a title.'),
    instructions:
      change.instructions === undefined
        ? undefined
        : asWritten(change.instructions, 'Say what Claude should do.'),
    cron,
    conversationId:
      change.conversationId === undefined
        ? undefined
        : await existingConversation(db, change.conversationId),
    cwd: change.cwd === undefined ? undefined : workingFolder(config, change.cwd),
    isEnabled,
    nextRunAt: !isEnabled ? null : isRetimed ? firstRun(cron, now) : undefined,
  };
  const row = await events.afterSave(
    () => unlessGone(() => db.schedule.update({ where: { id }, data })),
    (saved) => [scheduleEvent('updated', saved)],
  );
  return toSchedule(row, now);
}

/** The tasks and runs it made stay, with no schedule. */
export async function deleteSchedule(db: Database, events: Events, id: number): Promise<void> {
  await findSchedule(db, id);
  await events.afterSave(
    () => unlessGone(() => db.schedule.delete({ where: { id } })),
    (saved) => [scheduleEvent('deleted', saved)],
  );
}

export function cronPreview(expression: string, now = new Date()): CronPreview {
  const { error, description, next } = readCron(expression, now, 3);
  return {
    isValid: error === null,
    description,
    nextRuns: next.map((at) => at.toISOString()),
    error,
  };
}

async function findSchedule(db: Database, id: number): Promise<Row> {
  const row = await db.schedule.findUnique({ where: { id } });
  if (!row) throw new ApiError(404, 'not_found', 'That schedule no longer exists.');
  return row;
}

function required(text: string, message: string): string {
  if (!text.trim()) throw new ApiError(400, 'bad_request', message);
  return text.trim();
}

/** Kept as written, as a prompt's are: Markdown can start with an indented block. */
function asWritten(text: string, message: string): string {
  required(text, message);
  return text;
}

function validCron(expression: string, now: Date): string {
  const { error } = readCron(expression, now);
  if (error) throw new ApiError(400, 'bad_request', error);
  return expression.trim().replace(/\s+/g, ' ');
}

function firstRun(cron: string, now: Date): Date | null {
  return readCron(cron, now).next[0] ?? null;
}

/** Where Claude works: the folder given, or duet-lite's default. A schedule always has one. */
function workingFolder(config: Config, cwd: string | undefined): string {
  return existingFolder(cwd ?? null, 'schedule') ?? config.defaultCwd;
}

async function existingConversation(db: Database, id: number | null): Promise<number | null> {
  if (id === null) return null;
  if (!(await db.conversation.findUnique({ where: { id }, select: { id: true } }))) {
    throw new ApiError(400, 'bad_request', `There is no conversation ${id}.`);
  }
  return id;
}

async function unlessGone<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new ApiError(404, 'not_found', 'That schedule no longer exists.');
    }
    throw error;
  }
}

export function scheduleEvent(change: 'created' | 'updated' | 'deleted', row: Row) {
  // Not its conversation's change: a schedule only posts there, it doesn't belong to it.
  return changed({ change, resource: 'schedule', id: row.id });
}

/** `cronError` is worked out: a schedule brought in from the old app can hold one that never ran. */
function toSchedule(row: Row, now: Date): Schedule {
  const { error, description } = readCron(row.cron, now);
  return {
    id: row.id,
    title: row.title,
    cron: row.cron,
    instructions: row.instructions,
    conversationId: row.conversationId,
    cwd: row.cwd,
    isEnabled: row.isEnabled,
    cronDescription: description ?? `Can’t run: ${error ?? ''}`,
    cronError: error,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    nextRunAt: row.isEnabled && !error ? (row.nextRunAt?.toISOString() ?? null) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
