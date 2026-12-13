// Which documents a run wrote (`Run.changedDocumentIds`), so its reply can show them, as today's thread shows
// `report.md · new`. Claude writes files with its own tools, never through the API, so the run's folder is compared
// as it was when the run started and when it ended. One run works in a folder at a time; a file the user's editor
// saved meanwhile counts too, as it does today.
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import * as repo from './documents.repository.ts';
import { ownerFolder, type Owner } from './files.ts';
import { syncPaths } from './watcher.ts';

/** Each file in a folder, by stored path (`tasks/12/report.md`), with its size and time. */
export type FolderState = ReadonlyMap<string, string>;

/** Whose folder a run works in: a run on a task's or a meeting's conversation works in theirs. */
export function runOwner(run: {
  taskId: number | null;
  meetingId: number | null;
  conversationId: number | null;
}): Owner | null {
  if (run.taskId !== null) return { taskId: run.taskId, meetingId: null, conversationId: null };
  if (run.meetingId !== null)
    return { taskId: null, meetingId: run.meetingId, conversationId: null };
  if (run.conversationId !== null)
    return { taskId: null, meetingId: null, conversationId: run.conversationId };
  return null;
}

export function folderState(dataFolder: string, owner: Owner | null): FolderState {
  const state = new Map<string, string>();
  if (!owner) return state;
  const folder = path.join(dataFolder, ownerFolder(owner));
  if (!existsSync(folder)) return state;
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) continue; // Gone since it was listed.
    const stored = path.relative(dataFolder, file).split(path.sep).join('/');
    state.set(stored, `${String(stat.size)}:${String(stat.mtimeMs)}`);
  }
  return state;
}

/**
 * The documents written since `before`: new files and changed ones, oldest path first. Their records are brought
 * up to date first, as the watcher would a moment later, so each has its id. What isn't a document, such as an
 * editor's backup file, has no record and is left out.
 */
export async function documentsWritten(
  config: Config,
  db: Database,
  events: Events,
  owner: Owner | null,
  before: FolderState,
): Promise<number[]> {
  const after = folderState(config.dataFolder, owner);
  const written = [...after]
    .filter(([stored, state]) => before.get(stored) !== state)
    .map(([stored]) => stored)
    .sort();
  if (written.length === 0) return [];
  await syncPaths(config, db, events, written);
  const ids: number[] = [];
  for (const stored of written) {
    const record = await repo.findDocumentByPath(db, stored);
    if (record) ids.push(record.id);
  }
  return ids;
}
