// Notices when Claude or the user's editor adds, changes or deletes a document's file, so its record and the app
// keep up. The files are the truth: Claude edits them with its own tools, never through the API.
import { existsSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import type { DocumentKind } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import { MEETING_DOCUMENTS } from '../../runner/meeting-prompts.ts';
import { LESSONS_FILE } from '../../runner/task-prompts.ts';
import { tagEvents } from '../conversations/tags.service.ts';
import * as repo from './documents.repository.ts';
import { documentChanged } from './documents.service.ts';
import { cleanName, filePath, isTextType, mediaTypeOf, writingNow, type Owner } from './files.ts';

/** Where documents are: `tasks/12/notes.md`, from the data folder. Anything else there isn't one. */
const DOCUMENT_PATH = /^(tasks|meetings|conversations)\/(\d+)\/(.+)$/;
/** Only these folders hold documents: the rest, such as the database, changes often and isn't watched for. */
const OWNERS = /^(tasks|meetings|conversations)\//;
/** An editor's backup or lock file, such as `notes.md~` or `#notes.md#`, is no document. */
const EDITOR_FILE = /(~|^#.*#)$/;
/** An owner's whole folder, such as `tasks/12`. */
const OWNER_FOLDER = /^(tasks|meetings|conversations)\/\d+$/;
/** An editor saves in bursts: a temporary file, a rename, a change of time. Wait for the last. */
const SETTLE_MS = 150;

/**
 * What a file Claude wrote is, by the name its prompt gave it: a task's lessons, or a meeting's prep, summary or
 * cleaned-up transcript, which the meeting's page has a tab for. The raw transcript stays an artifact, so the tab
 * never shows it in place of the clean one.
 */
function kindOf(owner: Owner, name: string): DocumentKind {
  if (owner.taskId !== null && name === LESSONS_FILE) return 'lessons';
  if (owner.meetingId !== null) {
    for (const kind of ['prep', 'summary', 'transcript'] as const) {
      if (name === MEETING_DOCUMENTS[kind]) return kind;
    }
  }
  return 'artifact';
}

export interface DocumentWatcher {
  close(): void;
}

export function watchDocuments(config: Config, db: Database, events: Events): DocumentWatcher {
  const sync = new DocumentSync(config, db, events);
  const pending = new Map<string, NodeJS.Timeout>();
  const later = (stored: string) => {
    clearTimeout(pending.get(stored));
    pending.set(
      stored,
      setTimeout(() => {
        pending.delete(stored);
        sync.notice(stored).catch((error: unknown) => {
          process.stderr.write(`Couldn't keep up with ${stored}: ${String(error)}\n`);
        });
      }, SETTLE_MS),
    );
  };
  let watcher: FSWatcher | undefined;
  try {
    watcher = watch(config.dataFolder, { recursive: true }, (_event, name) => {
      const stored = name?.split(path.sep).join('/');
      if (stored && OWNERS.test(stored)) later(stored);
    });
    // A watch that fails later, such as the folder going away, stops noticing; it mustn't stop the server.
    watcher.on('error', (error) => {
      process.stderr.write(`Stopped noticing document changes: ${String(error)}\n`);
    });
  } catch (error) {
    process.stderr.write(`Can't notice document changes: ${String(error)}\n`);
  }
  // Files added while duet-lite wasn't running. Only adds and updates: a record without its file is left alone.
  for (const stored of sync.filesOnDisk()) later(stored);
  return {
    close() {
      watcher?.close();
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    },
  };
}

/** Brings the records for these stored paths in step with the disk now, without waiting for the watcher. */
export async function syncPaths(
  config: Config,
  db: Database,
  events: Events,
  stored: readonly string[],
): Promise<void> {
  const sync = new DocumentSync(config, db, events);
  for (const one of stored) await sync.notice(one);
}

class DocumentSync {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;

  constructor(config: Config, db: Database, events: Events) {
    this.config = config;
    this.db = db;
    this.events = events;
  }

  /** Every file in the owners' folders, as stored paths. */
  filesOnDisk(): string[] {
    const files: string[] = [];
    for (const kind of ['tasks', 'meetings', 'conversations']) {
      const folder = path.join(this.config.dataFolder, kind);
      if (!existsSync(folder)) continue;
      for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        files.push(path.relative(this.config.dataFolder, file).split(path.sep).join('/'));
      }
    }
    return files;
  }

  /** Brings the records for one path in step with the disk. */
  async notice(stored: string): Promise<void> {
    if (OWNER_FOLDER.test(stored)) {
      // The whole folder went away: so do the records of what was in it.
      if (!existsSync(path.join(this.config.dataFolder, stored))) await this.gone(stored, null);
      return;
    }
    const match = DOCUMENT_PATH.exec(stored);
    if (!match) return;
    const [, kind = '', id = '', rest = ''] = match;
    let name;
    try {
      name = cleanName(rest);
    } catch {
      return; // Hidden files, an editor's swap files and the like aren't documents.
    }
    if (EDITOR_FILE.test(path.posix.basename(name))) return;
    const owner = await this.owner(kind, Number(id));
    if (!owner) return;
    let file;
    try {
      file = filePath(this.config.dataFolder, stored, owner);
    } catch {
      return; // Somewhere it mustn't lead, such as through a symlink.
    }
    if (writingNow.has(file)) return;

    const stat = existsSync(file) ? statSync(file) : null;
    const record = await repo.findDocumentByPath(this.db, stored);
    if (stat?.isDirectory()) {
      // A folder moved in: each file in it.
      for (const inside of readdirSync(file, { recursive: true, withFileTypes: true })) {
        if (inside.isFile()) {
          const child = path.relative(
            this.config.dataFolder,
            path.join(inside.parentPath, inside.name),
          );
          await this.notice(child.split(path.sep).join('/'));
        }
      }
      return;
    }
    if (!stat) return this.gone(stored, record);
    if (!record) return this.added(stored, name, owner, stat);
    const isChanged =
      stat.size !== record.size || stat.mtime.getTime() > record.updatedAt.getTime();
    // Every file Claude wrote in a meeting was once recorded as an artifact, so its summary had no tab. The check of
    // what's on disk when duet-lite starts puts those right.
    const isNow = record.kind === 'artifact' ? kindOf(owner, name) : record.kind;
    if (!isChanged && isNow === record.kind) return;
    await this.events.afterSave(
      () =>
        repo.updateDocument(this.db, record.id, {
          kind: isNow,
          size: stat.size,
          // The file's own time: putting its kind right doesn't make it newer.
          updatedAt: isChanged ? stat.mtime : record.updatedAt,
        }),
      (row) => (row ? [documentChanged('updated', row)] : []),
    );
  }

  private async added(
    stored: string,
    name: string,
    owner: Owner,
    stat: { size: number; mtime: Date; birthtime: Date },
  ) {
    const mediaType = mediaTypeOf(name);
    await this.events.afterSave(
      () =>
        repo.createDocument(this.db, {
          ...owner,
          kind: kindOf(owner, name),
          name,
          path: stored,
          mediaType,
          isText: isTextType(mediaType),
          size: stat.size,
          createdAt: stat.birthtime.getTime() > 0 ? stat.birthtime : stat.mtime,
          updatedAt: stat.mtime,
        }),
      (row) => (row ? [documentChanged('created', row)] : []),
    );
  }

  // The file or its folder went away: so do their records.
  private async gone(stored: string, record: repo.DocumentRow | null) {
    if (record) {
      await this.events.afterSave(
        () => repo.deleteDocument(this.db, record.id),
        (deleted) =>
          deleted
            ? [documentChanged('deleted', deleted.document), ...tagEvents(deleted.retagged)]
            : [],
      );
    }
    await this.events.afterSave(
      () => repo.deleteDocumentsUnder(this.db, stored),
      ({ documents, retagged }) => [
        ...documents.map((row) => documentChanged('deleted', row)),
        ...tagEvents(retagged),
      ],
    );
  }

  /** The owner, if it exists and may have documents: a deleted task, or a task's conversation, may not. */
  private async owner(kind: string, id: number): Promise<Owner | null> {
    if (kind === 'tasks') {
      return (await repo.findLiveTask(this.db, id))
        ? { taskId: id, meetingId: null, conversationId: null }
        : null;
    }
    if (kind === 'meetings') {
      return (await repo.findMeeting(this.db, id))
        ? { taskId: null, meetingId: id, conversationId: null }
        : null;
    }
    const conversation = await repo.findConversation(this.db, id);
    if (!conversation || conversation.taskId !== null || conversation.meetingId !== null)
      return null;
    return { taskId: null, meetingId: null, conversationId: id };
  }
}
