// Memories: short things Claude knows about the user, written by the user or saved by Claude's runs.
//
// Who wrote one comes from the caller's token, never the body: a run's memory is Claude's, needs the user's
// review, and can only be saved while auto-save is on.
import type { Memory, MemoryCreate, MemoryUpdate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { FastifyRequest } from 'fastify';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Memory as Row } from '../../generated/prisma/client.ts';
import { findProject } from '../projects/projects.service.ts';

type Transaction = Prisma.TransactionClient;

/**
 * Looks like a credential: refused, since memory goes to every run. API keys and tokens by their well-known
 * prefixes, private keys, and "password: …". The old app's pattern, except that it put the private key behind
 * a `\b`, which never matches before a `-`, so it let private keys through.
 */
const SECRET =
  /\b(sk-[a-z0-9_-]{16,}|xox[abprs]-[a-z0-9-]{10,}|gh[pousr]_[a-z0-9]{20,}|AKIA[0-9A-Z]{16})|-----BEGIN [A-Z ]*PRIVATE KEY|\bpassword\s*[:=]\s*\S+/i;

export async function listMemories(db: Database, search = ''): Promise<Memory[]> {
  const words = normalized(search).split(' ').filter(Boolean);
  const rows = await db.memory.findMany({ orderBy: { id: 'asc' } });
  // In memory, not SQL: memories are few, and matching ignores case and punctuation the same on any database.
  return rows
    .filter((row) => {
      const haystack = normalized(`${row.title} ${row.body} ${row.kind}`);
      return words.every((word) => haystack.includes(word));
    })
    .map(toMemory);
}

export async function listProjectMemories(db: Database, projectId: number): Promise<Memory[]> {
  await findProject(db, projectId);
  const rows = await db.memory.findMany({ where: { projectId }, orderBy: { id: 'asc' } });
  return rows.map(toMemory);
}

export async function getMemory(db: Database, id: number): Promise<Memory> {
  return toMemory(await findMemory(db, id));
}

export async function createMemory(
  db: Database,
  events: Events,
  caller: FastifyRequest['caller'],
  input: MemoryCreate,
): Promise<Memory> {
  const byClaude = caller.kind === 'run';
  if (byClaude) await refuseUnlessAutoSave(db);
  const title = cleanTitle(input.title);
  // A memory with only a title is still worth something: its body says the same.
  const body = (input.body ?? '').trim() || title;
  refuseSecrets(title, body);
  const projectId = await existingProject(db, input.projectId ?? null);
  // A run's memory comes from the task it works on, whatever it sends.
  const taskId = byClaude
    ? await taskOfRun(db, caller.runId)
    : await existingTask(db, input.taskId ?? null);
  const row = await events.afterSave(
    // One transaction, so two saves of the same title at once can't both pass the check.
    () =>
      db.$transaction(async (tx) => {
        await refuseDuplicate(tx, title, projectId, null);
        return tx.memory.create({
          data: {
            title,
            body,
            kind: input.kind,
            projectId,
            taskId,
            isPinned: input.isPinned,
            author: byClaude ? 'claude' : 'user',
            isReviewed: !byClaude,
          },
        });
      }),
    (saved) => [memoryEvent('created', saved)],
  );
  return toMemory(row);
}

export async function updateMemory(
  db: Database,
  events: Events,
  caller: FastifyRequest['caller'],
  id: number,
  change: MemoryUpdate,
): Promise<Memory> {
  const byClaude = caller.kind === 'run';
  if (byClaude && change.isReviewed !== undefined) {
    throw new ApiError(403, 'forbidden', 'Only the user can mark a memory as reviewed.');
  }
  // Changing a memory is saving to it: with auto-save off, Claude leaves memory alone.
  if (byClaude) await refuseUnlessAutoSave(db);
  const current = await findMemory(db, id);
  const title = change.title === undefined ? undefined : cleanTitle(change.title);
  // A blank body says the title again, as when it was added.
  const body =
    change.body === undefined ? undefined : change.body.trim() || (title ?? current.title);
  refuseSecrets(title ?? '', body ?? '');
  const projectId =
    change.projectId === undefined ? undefined : await existingProject(db, change.projectId);
  const status = change.status ?? current.status;
  const mayClash =
    status === 'active' && (title !== undefined || projectId !== undefined || !!change.status);
  // Claude's changes need a fresh look. The user's own edit to what it says counts as one.
  const isReviewed = byClaude
    ? false
    : (change.isReviewed ?? (title !== undefined || body !== undefined ? true : undefined));
  // `author` stays who first wrote it; a run's change shows as needing review instead.
  const row = await events.afterSave(
    () =>
      unlessGone(() =>
        db.$transaction(async (tx) => {
          if (mayClash) {
            await refuseDuplicate(tx, title ?? current.title, projectId ?? current.projectId, id);
          }
          return tx.memory.update({
            where: { id },
            data: {
              title,
              body,
              kind: change.kind,
              projectId,
              isPinned: change.isPinned,
              status: change.status,
              isReviewed,
            },
          });
        }),
      ),
    (saved) => [memoryEvent('updated', saved)],
  );
  return toMemory(row);
}

export async function deleteMemory(db: Database, events: Events, id: number): Promise<void> {
  await findMemory(db, id);
  await events.afterSave(
    () => unlessGone(() => db.memory.delete({ where: { id } })),
    (saved) => [memoryEvent('deleted', saved)],
  );
}

async function findMemory(db: Database, id: number): Promise<Row> {
  const row = await db.memory.findUnique({ where: { id } });
  if (!row) throw new ApiError(404, 'not_found', 'That memory no longer exists.');
  return row;
}

function cleanTitle(title: string): string {
  const clean = title.replace(/\s+/g, ' ').trim();
  if (!clean) throw new ApiError(400, 'bad_request', 'Give the memory a title.');
  return clean;
}

function refuseSecrets(title: string, body: string): void {
  if (SECRET.test(`${title}\n${body}`)) {
    throw new ApiError(
      400,
      'bad_request',
      'That looks like a password or key. Memories must not hold secrets.',
    );
  }
}

/** Two active memories with the same title for the same project would be sent twice, and drift apart. */
async function refuseDuplicate(
  db: Transaction,
  title: string,
  projectId: number | null,
  exceptId: number | null,
): Promise<void> {
  const others = await db.memory.findMany({
    where: { status: 'active', projectId, id: exceptId === null ? undefined : { not: exceptId } },
    select: { id: true, title: true },
  });
  const same = others.find((other) => normalized(other.title) === normalized(title));
  if (same) {
    throw new ApiError(
      409,
      'conflict',
      `Memory ${same.id} already has that title. Change that one instead.`,
      { memoryId: same.id },
    );
  }
}

async function existingProject(db: Database, id: number | null): Promise<number | null> {
  if (id === null) return null;
  if (!(await db.project.findUnique({ where: { id }, select: { id: true } }))) {
    throw new ApiError(400, 'bad_request', `There is no project ${id}.`);
  }
  return id;
}

async function existingTask(db: Database, id: number | null): Promise<number | null> {
  if (id === null) return null;
  if (!(await db.task.findFirst({ where: { id, deletedAt: null }, select: { id: true } }))) {
    throw new ApiError(400, 'bad_request', `There is no task ${id}.`);
  }
  return id;
}

/** Settings are a row made on first use, so none yet means the defaults: auto-save on, as in the schema. */
async function refuseUnlessAutoSave(db: Database): Promise<void> {
  const settings = await db.settings.findUnique({ where: { id: 1 } });
  if (settings?.isMemoryAutoSaveOn ?? true) return;
  throw new ApiError(
    403,
    'forbidden',
    'Saving to memory is turned off. Tell the user what you would have saved instead.',
  );
}

async function taskOfRun(db: Database, runId: number): Promise<number | null> {
  const run = await db.run.findUnique({ where: { id: runId }, select: { taskId: true } });
  return run?.taskId ?? null;
}

async function unlessGone<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new ApiError(404, 'not_found', 'That memory no longer exists.');
    }
    throw error;
  }
}

/** Lower case, punctuation as spaces: "Priya Shah (ops)" matches "priya shah ops". */
function normalized(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function memoryEvent(change: 'created' | 'updated' | 'deleted', row: Row) {
  return changed({ change, resource: 'memory', id: row.id, taskId: row.taskId });
}

function toMemory(row: Row): Memory {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    kind: row.kind as Memory['kind'],
    projectId: row.projectId,
    isPinned: row.isPinned,
    taskId: row.taskId,
    status: row.status as Memory['status'],
    author: row.author as Memory['author'],
    isReviewed: row.isReviewed,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
