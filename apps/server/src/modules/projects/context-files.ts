// A project's context folder: reference material Claude can read, listed and read from disk, never stored.
//
// Everything here stays inside the folder. A path from the request is checked segment by segment, then where it
// really is, through symlinks, so `..` or a link can't reach the rest of the disk.
import type { Dirent } from 'node:fs';
import { open, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ContextFile, ContextFileContent } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { findProject } from './projects.service.ts';

/** The spec's limit. */
const MAX_FILES = 1000;
/** Folders below the context folder. Deeper is rarely reference material. */
const MAX_DEPTH = 6;
/** The spec's limit for `text`. */
const MAX_TEXT_BYTES = 1024 * 1024;
/** Dependencies and builds: large, and not what the user means by reference material. As the old app skipped. */
const SKIPPED = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', 'dist', 'build']);

export async function listContextFiles(db: Database, projectId: number): Promise<ContextFile[]> {
  const root = await contextFolderOf(db, projectId);
  if (root === null) return [];
  const files: ContextFile[] = [];
  await walk(root, '', 0, files);
  return files;
}

export async function getContextFile(
  db: Database,
  projectId: number,
  relative: string,
): Promise<ContextFileContent> {
  const root = await contextFolderOf(db, projectId);
  const segments = relative.split('/');
  // Only what the list would show: no hidden or skipped files, and nothing that climbs out.
  if (root === null || segments.some((segment) => !isListed(segment))) throw noSuchFile();
  const real = await realpath(path.join(root, ...segments)).catch(() => null);
  if (real === null || !isInside(real, root)) throw noSuchFile();
  const info = await stat(real);
  if (!info.isFile()) throw noSuchFile();
  return {
    path: segments.join('/'),
    size: info.size,
    updatedAt: info.mtime.toISOString(),
    text: await readText(real),
  };
}

/** The folder, through symlinks, or null if the project has none. 404 if it's set but gone. */
async function contextFolderOf(db: Database, projectId: number): Promise<string | null> {
  const { contextFolder } = await findProject(db, projectId);
  if (contextFolder === null) return null;
  const real = await realpath(contextFolder).catch(() => null);
  if (real === null || !(await stat(real)).isDirectory()) {
    throw new ApiError(404, 'not_found', `The context folder ${contextFolder} is gone.`);
  }
  return real;
}

async function walk(folder: string, prefix: string, depth: number, files: ContextFile[]) {
  if (depth > MAX_DEPTH) return; // the root is 0, so files sit at most MAX_DEPTH folders down
  let entries: Dirent[];
  try {
    entries = await readdir(folder, { withFileTypes: true });
  } catch {
    return; // unreadable: list what can be read
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (files.length >= MAX_FILES) return;
    // Symlinks aren't followed: they can point outside the folder.
    if (!isListed(entry.name) || entry.isSymbolicLink()) continue;
    const full = path.join(folder, entry.name);
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await walk(full, relative, depth + 1, files);
    } else if (entry.isFile()) {
      const info = await stat(full).catch(() => null);
      if (info)
        files.push({ path: relative, size: info.size, updatedAt: info.mtime.toISOString() });
    }
  }
}

// Lower case: on macOS's disk, NODE_MODULES is the same folder as node_modules.
function isListed(name: string): boolean {
  return (
    name !== '' && !name.startsWith('.') && !SKIPPED.has(name.toLowerCase()) && !name.includes('\\')
  );
}

function isInside(file: string, folder: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** The file as text, or null if it's over the limit or isn't UTF-8 text, such as a PDF or an image. */
async function readText(file: string): Promise<string | null> {
  const handle = await open(file, 'r');
  try {
    // At most one byte past the limit, whatever stat said: the file may have grown since.
    const buffer = Buffer.alloc(MAX_TEXT_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_TEXT_BYTES) return null;
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.includes(0)) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

function noSuchFile(): ApiError {
  return new ApiError(404, 'not_found', 'There is no such file in the context folder.');
}
