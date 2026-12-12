// Folders the user points duet-lite at: where Claude works, and what it reads. Shared by projects, prompts and
// schedules, so each takes a folder the same way.
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ApiError } from '../../http/errors.ts';

/**
 * An existing folder, as an absolute path. `~` is the user's home, as in a terminal. Blank or null clears it.
 * Throws 400 if there's nothing there, or it's a file: Claude can't work in a folder that isn't one.
 */
export function existingFolder(raw: string | null, what: string): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const folder = path.resolve(trimmed.replace(/^~(?=$|\/)/, homedir()));
  let isFolder: boolean;
  try {
    isFolder = statSync(folder).isDirectory();
  } catch {
    throw new ApiError(400, 'bad_request', `There is no folder at ${folder} for the ${what}.`);
  }
  if (!isFolder) throw new ApiError(400, 'bad_request', `${folder} is a file, not a folder.`);
  return folder;
}
