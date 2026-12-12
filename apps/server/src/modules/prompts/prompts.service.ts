// Saved prompts (the old app's "actions"): one click makes a task from one, or runs it on the open task.
import type { Prompt, PromptCreate, PromptUpdate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Prompt as Row } from '../../generated/prisma/client.ts';
import { existingFolder } from '../projects/folders.ts';

const DEFAULT_ICON = '⚡';

export async function listPrompts(db: Database): Promise<Prompt[]> {
  return (await db.prompt.findMany({ orderBy: { id: 'asc' } })).map(toPrompt);
}

export async function getPrompt(db: Database, id: number): Promise<Prompt> {
  return toPrompt(await findPrompt(db, id));
}

export async function createPrompt(
  db: Database,
  events: Events,
  input: PromptCreate,
): Promise<Prompt> {
  const data = {
    title: required(input.title, 'Give the prompt a title.'),
    instructions: requiredAsWritten(input.instructions, 'Say what Claude should do.'),
    icon: input.icon === undefined ? undefined : cleanIcon(input.icon),
    place: input.place,
    question: input.question === undefined ? undefined : cleanQuestion(input.question),
    cwd: input.cwd === undefined ? undefined : existingFolder(input.cwd, 'prompt'),
  };
  const row = await events.afterSave(
    () => db.prompt.create({ data }),
    (saved) => [changed({ change: 'created', resource: 'prompt', id: saved.id })],
  );
  return toPrompt(row);
}

export async function updatePrompt(
  db: Database,
  events: Events,
  id: number,
  change: PromptUpdate,
): Promise<Prompt> {
  await findPrompt(db, id);
  const data = {
    title:
      change.title === undefined ? undefined : required(change.title, 'Give the prompt a title.'),
    instructions:
      change.instructions === undefined
        ? undefined
        : requiredAsWritten(change.instructions, 'Say what Claude should do.'),
    icon: change.icon === undefined ? undefined : cleanIcon(change.icon),
    place: change.place,
    question: change.question === undefined ? undefined : cleanQuestion(change.question),
    cwd: change.cwd === undefined ? undefined : existingFolder(change.cwd, 'prompt'),
  };
  const row = await events.afterSave(
    () => unlessGone(() => db.prompt.update({ where: { id }, data })),
    () => [changed({ change: 'updated', resource: 'prompt', id })],
  );
  return toPrompt(row);
}

/** What it made stays: its tasks and runs keep their history, with no prompt. */
export async function deletePrompt(db: Database, events: Events, id: number): Promise<void> {
  await findPrompt(db, id);
  await events.afterSave(
    () => unlessGone(() => db.prompt.delete({ where: { id } })),
    () => [changed({ change: 'deleted', resource: 'prompt', id })],
  );
}

async function findPrompt(db: Database, id: number): Promise<Row> {
  const row = await db.prompt.findUnique({ where: { id } });
  if (!row) throw new ApiError(404, 'not_found', 'That prompt no longer exists.');
  return row;
}

function required(text: string, message: string): string {
  const trimmed = text.trim();
  if (!trimmed) throw new ApiError(400, 'bad_request', message);
  return trimmed;
}

/** Kept as written: Markdown can start with an indented code block. Only blank is refused. */
function requiredAsWritten(text: string, message: string): string {
  required(text, message);
  return text;
}

/**
 * One emoji: the first character as people see it, which can be several code points (✉️, 👩‍💻). The old app kept
 * two code points, which split some emoji. Blank is the default.
 */
function cleanIcon(icon: string): string {
  const [first] = new Intl.Segmenter().segment(icon.trim());
  return first?.segment ?? DEFAULT_ICON;
}

/** A blank question is none: the prompt runs without asking. */
function cleanQuestion(question: string | null): string | null {
  return question?.trim() || null;
}

async function unlessGone<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new ApiError(404, 'not_found', 'That prompt no longer exists.');
    }
    throw error;
  }
}

function toPrompt(row: Row): Prompt {
  return {
    id: row.id,
    title: row.title,
    icon: row.icon,
    place: row.place as Prompt['place'],
    question: row.question,
    instructions: row.instructions,
    cwd: row.cwd,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
