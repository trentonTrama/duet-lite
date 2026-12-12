// Reading runs and their logs, and stopping them. Starting one is the runner's (src/runner/runner.ts).
import { open } from 'node:fs/promises';
import path from 'node:path';
import type { Run, RunLog, RunStatus } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import * as runs from './runs.repository.ts';

/** The most of a log the API sends: the end, which says how the run went. */
const LOG_LIMIT = 1024 * 1024;

type Parent = Parameters<typeof runs.parentExists>[1];
const PARENT_FIELD = {
  task: 'taskId',
  meeting: 'meetingId',
  conversation: 'conversationId',
  schedule: 'scheduleId',
} as const;

export function listRuns(db: Database, status?: RunStatus): Promise<Run[]> {
  return runs.listRuns(db, status ? { status } : {});
}

/** The runs of one task, meeting, conversation or schedule, newest first. */
export async function listRunsOf(db: Database, parent: Parent, id: number): Promise<Run[]> {
  if (!(await runs.parentExists(db, parent, id))) {
    throw new ApiError(404, 'not_found', `That ${parent} no longer exists.`);
  }
  return runs.listRuns(db, { [PARENT_FIELD[parent]]: id });
}

export async function getRun(db: Database, id: number): Promise<Run> {
  const row = await runs.findRun(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That run no longer exists.');
  return runs.toRun(row);
}

export async function readRunLog(config: Config, db: Database, id: number): Promise<RunLog> {
  const row = await runs.findRun(db, id);
  if (!row) throw new ApiError(404, 'not_found', 'That run no longer exists.');
  // A run that hasn't started has nothing to show yet.
  if (!row.logPath) return { text: '', isTruncated: false };
  const runsFolder = path.join(config.dataFolder, 'runs');
  const file = path.resolve(config.dataFolder, row.logPath);
  // The path is the runner's own, but a log is only ever read from runs/.
  if (path.dirname(file) !== runsFolder) return { text: '', isTruncated: false };
  return readTail(file, LOG_LIMIT);
}

async function readTail(file: string, limit: number): Promise<RunLog> {
  let handle;
  try {
    handle = await open(file, 'r');
  } catch {
    return { text: '', isTruncated: false };
  }
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, limit);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    let text = buffer.toString('utf8');
    // Cut at a line, so the text starts with a whole event rather than half a character or half a line.
    if (size > limit) text = text.slice(text.indexOf('\n') + 1);
    return { text, isTruncated: size > limit };
  } finally {
    await handle.close();
  }
}
