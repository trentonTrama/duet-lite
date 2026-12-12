// Where documents live on disk, and keeping every path inside its folder. A document's name comes from the user or
// from Claude, so it's never trusted to stay where it belongs on its own.
import { existsSync, mkdirSync, realpathSync, renameSync } from 'node:fs';
import path from 'node:path';
import { ApiError } from '../../http/errors.ts';

export type Owner =
  | { taskId: number; meetingId: null; conversationId: null }
  | { taskId: null; meetingId: number; conversationId: null }
  | { taskId: null; meetingId: null; conversationId: number };

/**
 * Files the API is writing right now, by absolute path. The watcher leaves them alone, so it can't record a file
 * the API is about to record itself.
 */
export const writingNow = new Set<string>();

/** The owner's folder, from the data folder: `tasks/12`, `meetings/1` or `conversations/5`. */
export function ownerFolder(owner: Owner): string {
  if (owner.taskId !== null) return path.join('tasks', String(owner.taskId));
  if (owner.meetingId !== null) return path.join('meetings', String(owner.meetingId));
  return path.join('conversations', String(owner.conversationId));
}

const MAX_NAME = 200;

/**
 * Checks a name and gives it one spelling: relative, forward slashes, no `.` or `..` parts, nothing hidden. A
 * subfolder is fine. Throws 400 otherwise.
 */
export function cleanName(name: string): string {
  const parts = name.trim().split('/');
  const bad =
    name.length > MAX_NAME ||
    name.includes('\\') ||
    name.includes('\0') ||
    parts.some((part) => part === '' || part.startsWith('.') || part.trim() !== part);
  if (bad) {
    throw new ApiError(
      400,
      'bad_request',
      'Name the document like notes.md or drafts/notes.md: no leading dots, backslashes or empty folders.',
    );
  }
  return parts.join('/');
}

/**
 * The file's absolute path, for a path stored from the data folder. Throws 404 rather than reach outside its
 * folder, including through a symlink: a stored path, or a link Claude made, can't lead elsewhere.
 */
export function filePath(dataFolder: string, stored: string, owner: Owner): string {
  const folder = path.resolve(dataFolder, ownerFolder(owner));
  const file = path.resolve(dataFolder, stored);
  if (!isInside(file, folder)) throw outside();
  // What exists so far must also really be inside: the folder itself, then the deepest part of the path there is.
  const realFolder = existsSync(folder) ? realpathSync(folder) : folder;
  let existing = file;
  while (!existsSync(existing) && existing !== folder) existing = path.dirname(existing);
  if (existsSync(existing) && !isInside(realpathSync(existing), realFolder, true)) throw outside();
  if (existsSync(folder) && !isInside(realFolder, realpathSync(dataFolder))) throw outside();
  return file;
}

/** Moves a file to trash/, keeping its place there. Ids are never reused, but a name can be, so a clash gets a time. */
export function moveToTrash(dataFolder: string, stored: string, file: string): void {
  if (!existsSync(file)) return;
  const to = path.join(dataFolder, 'trash', stored);
  mkdirSync(path.dirname(to), { recursive: true });
  renameSync(file, existsSync(to) ? `${to}-${Date.now()}` : to);
}

const TYPES: Record<string, string> = {
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.json': 'application/json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

/** The media type for a name; plain text when there's no extension, since documents added here are text. */
export function mediaTypeOf(name: string): string {
  const extension = path.extname(name).toLowerCase();
  if (extension === '') return 'text/plain';
  return TYPES[extension] ?? 'application/octet-stream';
}

export const isTextType = (mediaType: string) =>
  mediaType.startsWith('text/') || ['application/json', 'application/yaml'].includes(mediaType);

function isInside(file: string, folder: string, orSame = false): boolean {
  const relative = path.relative(folder, file);
  if (relative === '') return orSame;
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

const outside = () => new ApiError(404, 'not_found', 'That document no longer exists.');
