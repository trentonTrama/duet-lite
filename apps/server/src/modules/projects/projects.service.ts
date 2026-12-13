// Projects: larger pieces of work that tasks, meetings, conversations and memories belong to.
import type {
  Project,
  ProjectCounts,
  ProjectCreate,
  ProjectUpdate,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Project as Row } from '../../generated/prisma/client.ts';
import { deleteTagsOf, tagEvents } from '../conversations/tags.service.ts';
import { existingFolder } from './folders.ts';

const CLOSED = ['done', 'dismissed'];
const NO_COUNTS: ProjectCounts = { tasks: 0, open: 0, closed: 0, unread: 0, running: 0 };

export async function listProjects(db: Database): Promise<Project[]> {
  const [rows, counts] = await Promise.all([
    db.project.findMany({ orderBy: { id: 'asc' } }),
    countTasks(db),
  ]);
  return rows.map((row) => toProject(row, counts.get(row.id)));
}

export async function getProject(db: Database, id: number): Promise<Project> {
  const row = await findProject(db, id);
  return toProject(row, (await countTasks(db, id)).get(id));
}

export async function createProject(
  db: Database,
  events: Events,
  input: ProjectCreate,
): Promise<Project> {
  const title = cleanTitle(input.title);
  const data = {
    title,
    status: input.status,
    brief: input.brief,
    cwd: input.cwd === undefined ? undefined : existingFolder(input.cwd, 'project'),
    contextFolder:
      input.contextFolder === undefined
        ? undefined
        : existingFolder(input.contextFolder, 'context folder'),
  };
  const row = await events.afterSave(
    async () => {
      if (input.key) {
        const key = input.key.toUpperCase();
        return unlessKeyTaken(() => db.project.create({ data: { ...data, key } }));
      }
      // A key we suggested can be taken by a project added at the same moment: suggest again, rather than tell
      // the user about a key they never chose.
      for (let attempt = 1; ; attempt++) {
        const key = await suggestKey(db, title);
        try {
          return await db.project.create({ data: { ...data, key } });
        } catch (error) {
          if (!isUniqueClash(error) || attempt >= 3) throw error;
        }
      }
    },
    (saved) => [changed({ change: 'created', resource: 'project', id: saved.id })],
  );
  return toProject(row, NO_COUNTS);
}

export async function updateProject(
  db: Database,
  events: Events,
  id: number,
  change: ProjectUpdate,
): Promise<Project> {
  await findProject(db, id);
  const data = {
    key: change.key?.toUpperCase(),
    title: change.title === undefined ? undefined : cleanTitle(change.title),
    status: change.status,
    brief: change.brief,
    cwd: change.cwd === undefined ? undefined : existingFolder(change.cwd, 'project'),
    contextFolder:
      change.contextFolder === undefined
        ? undefined
        : existingFolder(change.contextFolder, 'context folder'),
  };
  const row = await events.afterSave(
    () => unlessKeyTaken(() => unlessGone(() => db.project.update({ where: { id }, data }))),
    () => [changed({ change: 'updated', resource: 'project', id })],
  );
  return toProject(row, (await countTasks(db, id)).get(id));
}

/** Its tasks, meetings, conversations and memories stay, with no project: the schema sets theirs to null. */
export async function deleteProject(db: Database, events: Events, id: number): Promise<void> {
  await findProject(db, id);
  await events.afterSave(
    () =>
      unlessGone(() =>
        db.$transaction(async (tx) => {
          const retagged = await deleteTagsOf(tx, 'project', [id]);
          await tx.project.delete({ where: { id } });
          return retagged;
        }),
      ),
    (retagged) => [changed({ change: 'deleted', resource: 'project', id }), ...tagEvents(retagged)],
  );
}

export async function findProject(db: Database, id: number): Promise<Row> {
  const row = await db.project.findUnique({ where: { id } });
  if (!row) throw new ApiError(404, 'not_found', 'That project no longer exists.');
  return row;
}

function cleanTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) throw new ApiError(400, 'bad_request', 'Give the project a title.');
  return trimmed;
}

/** A unique key is the database's to enforce: two projects added at once could both see a key as free. */
async function unlessKeyTaken<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (isUniqueClash(error)) {
      throw new ApiError(409, 'conflict', 'Another project already has that key.');
    }
    throw error;
  }
}

/** Deleted after we looked, such as from another window: still a 404, not a 500. */
async function unlessGone<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new ApiError(404, 'not_found', 'That project no longer exists.');
    }
    throw error;
  }
}

function isUniqueClash(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const STOP_WORDS = new Set(['THE', 'A', 'AN', 'MY', 'OUR', 'NEW', 'PROJECT']);

/**
 * A short, unique badge from the title, as the old app made them: "Acme renewal" → ACME, "Website launch" →
 * WEBSI, "Q3 board deck" → BOARD. Always fits the spec's pattern: a letter, then 1 to 9 letters or digits.
 */
async function suggestKey(db: Database, title: string): Promise<string> {
  const words = title
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  // The first real word: the old app took "Q3" here and made QBD, which its own comment said was BOARD.
  const first = words.find((word) => !STOP_WORDS.has(word) && /^[A-Z][A-Z0-9]{2}/.test(word));
  let base = (first ?? words.map((word) => word[0]).join('')).slice(0, 5);
  if (!/^[A-Z]/.test(base)) base = `P${base}`.slice(0, 5);
  if (base.length < 2) base = `${base}PRJ`.slice(0, 3);
  const taken = new Set(
    (
      await db.project.findMany({ where: { key: { startsWith: base } }, select: { key: true } })
    ).map((project) => project.key),
  );
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}${n}`;
  return key;
}

/** Each project's task counts, worked out rather than stored. Deleted tasks don't count. */
async function countTasks(db: Database, projectId?: number): Promise<Map<number, ProjectCounts>> {
  const tasks = await db.task.findMany({
    where: { projectId: projectId ?? { not: null }, deletedAt: null },
    select: {
      projectId: true,
      status: true,
      _count: {
        select: {
          // A conversation is unread while it has a message newer than when the user last read it.
          conversations: { where: { lastMessageAt: { gt: db.conversation.fields.lastReadAt } } },
          runs: { where: { status: 'running' } },
        },
      },
    },
  });
  const counts = new Map<number, ProjectCounts>();
  for (const task of tasks) {
    if (task.projectId === null) continue;
    const count = counts.get(task.projectId) ?? { ...NO_COUNTS };
    count.tasks += 1;
    if (CLOSED.includes(task.status)) count.closed += 1;
    else count.open += 1;
    if (task._count.conversations > 0) count.unread += 1;
    if (task._count.runs > 0) count.running += 1;
    counts.set(task.projectId, count);
  }
  return counts;
}

function toProject(row: Row, counts: ProjectCounts = NO_COUNTS): Project {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    status: row.status as Project['status'],
    brief: row.brief,
    cwd: row.cwd,
    contextFolder: row.contextFolder,
    counts,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
