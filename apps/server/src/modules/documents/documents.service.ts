// Documents: the record of each file that belongs to a task, a meeting or a standalone conversation. The file is
// the truth: Claude and the user's editor change it directly, so reading a document first notices a change on disk.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  Document,
  DocumentCreate,
  DocumentKind,
  DocumentUpdate,
  WebLink,
} from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { tagEvents } from '../conversations/tags.service.ts';
import * as repo from './documents.repository.ts';
import {
  cleanName,
  filePath,
  isTextType,
  mediaTypeOf,
  moveToTrash,
  ownerFolder,
  writingNow,
  type Owner,
} from './files.ts';
import { webLinksIn, type Source } from './web-links.ts';

export type OwnerKind = 'task' | 'meeting' | 'conversation';

/** Text documents bigger than this aren't searched for web links. */
const MAX_LINK_SEARCH = 1024 * 1024;

export class DocumentsService {
  private readonly config: Config;
  private readonly db: Database;
  private readonly events: Events;

  constructor(config: Config, db: Database, events: Events) {
    this.config = config;
    this.db = db;
    this.events = events;
  }

  async list(kind?: DocumentKind): Promise<Document[]> {
    return this.refreshAll(await repo.findDocuments(this.db, kind ? { kind } : {}));
  }

  async listFor(kind: OwnerKind, id: number): Promise<Document[]> {
    const owner = await this.owner(kind, id);
    return this.refreshAll(await repo.findDocuments(this.db, owner));
  }

  async get(id: number): Promise<Document> {
    return toDocument(await this.refresh(await this.find(id)));
  }

  async create(kind: OwnerKind, id: number, body: DocumentCreate): Promise<Document> {
    const owner = await this.owner(kind, id);
    if (kind === 'conversation') {
      const conversation = await repo.findConversation(this.db, id);
      if (conversation?.taskId != null || conversation?.meetingId != null) {
        throw badRequest(
          'This conversation belongs to a task or a meeting: add the document there.',
        );
      }
    }
    const name = cleanName(body.name);
    const stored = path.posix.join(ownerFolder(owner).split(path.sep).join('/'), name);
    const file = filePath(this.config.dataFolder, stored, owner);
    if (existsSync(file)) throw alreadyThere();
    const mediaType = mediaTypeOf(name);
    if (!isTextType(mediaType)) throw badRequest('Only a text document can be added here.');

    const document = await this.events.afterSave(
      async () => {
        writingNow.add(file);
        try {
          return await this.writeAndRecord(file, body, { owner, name, stored, mediaType });
        } finally {
          writingNow.delete(file);
        }
      },
      (saved) => [documentChanged('created', saved)],
    );
    return toDocument(document);
  }

  private async writeAndRecord(
    file: string,
    body: DocumentCreate,
    {
      owner,
      name,
      stored,
      mediaType,
    }: { owner: Owner; name: string; stored: string; mediaType: string },
  ) {
    writeNew(file, body.content);
    const { size, mtime } = statSync(file);
    const saved = await repo.createDocument(this.db, {
      ...owner,
      kind: body.kind ?? 'artifact',
      name,
      path: stored,
      mediaType,
      size,
      isText: true,
      createdAt: mtime,
      updatedAt: mtime,
    });
    if (!saved) {
      rmSync(file);
      throw alreadyThere();
    }
    return saved;
  }

  async update(id: number, body: DocumentUpdate): Promise<Document> {
    const document = await this.refresh(await this.find(id));
    if (!document.isText) throw badRequest('Only a text document can be edited here.');
    if (
      body.lastSeenAt != null &&
      new Date(body.lastSeenAt).getTime() !== document.updatedAt.getTime()
    ) {
      throw new ApiError(
        409,
        'conflict',
        'That changed while you were looking at it. Reload and try again.',
      );
    }
    const file = filePath(this.config.dataFolder, document.path, ownerOf(document));
    const saved = await this.events.afterSave(
      async () => {
        writingNow.add(file);
        try {
          writeFileSync(file, body.content);
          const { size, mtime } = statSync(file);
          return await repo.updateDocument(this.db, id, { size, updatedAt: mtime });
        } finally {
          writingNow.delete(file);
        }
      },
      (row) => (row ? [documentChanged('updated', row)] : []),
    );
    if (!saved) throw notFound();
    return toDocument(saved);
  }

  async delete(id: number): Promise<void> {
    const document = await this.find(id);
    const file = filePath(this.config.dataFolder, document.path, ownerOf(document));
    const gone = await this.events.afterSave(
      async () => {
        const deleted = await repo.deleteDocument(this.db, id);
        if (!deleted) return null;
        try {
          moveToTrash(this.config.dataFolder, document.path, file);
        } catch (error) {
          // The record is gone, so this mustn't fail the request: the file is left where it was.
          process.stderr.write(`Couldn't move ${file} to the trash: ${String(error)}\n`);
        }
        return deleted;
      },
      (deleted) =>
        deleted
          ? [documentChanged('deleted', deleted.document), ...tagEvents(deleted.retagged)]
          : [],
    );
    if (!gone) throw notFound();
  }

  /** The file, with its own media type, for the content route. */
  async content(id: number): Promise<{ body: Buffer; mediaType: string; isText: boolean }> {
    const document = await this.find(id);
    const file = filePath(this.config.dataFolder, document.path, ownerOf(document));
    if (!existsSync(file)) throw notFound();
    return { body: readFileSync(file), mediaType: document.mediaType, isText: document.isText };
  }

  /** Web links in an owner's own text, its conversations' messages, and its text documents. */
  async webLinks(kind: OwnerKind, id: number): Promise<WebLink[]> {
    const owner = await this.owner(kind, id);
    const sources: Source[] = [];
    if (kind === 'task') {
      const task = await repo.findLiveTask(this.db, id);
      if (task) sources.push(textSource(task.description, task.updatedAt));
    } else if (kind === 'meeting') {
      const meeting = await repo.findMeeting(this.db, id);
      const description = meeting?.description ?? meeting?.syncedDescription;
      if (meeting && description) sources.push(textSource(description, meeting.updatedAt));
    }
    const conversations = kind === 'conversation' ? { id } : { [`${kind}Id`]: id };
    for (const message of await repo.findMessages(this.db, conversations)) {
      sources.push({
        text: message.body,
        at: message.createdAt,
        messageId: message.id,
        documentId: null,
      });
    }
    for (const document of await repo.findDocuments(this.db, owner)) {
      const text = this.readText(document);
      if (text !== null)
        sources.push({ text, at: document.updatedAt, messageId: null, documentId: document.id });
    }
    return webLinksIn(sources);
  }

  private readText(document: repo.DocumentRow): string | null {
    if (!document.isText) return null;
    try {
      const file = filePath(this.config.dataFolder, document.path, ownerOf(document));
      if (!existsSync(file) || statSync(file).size > MAX_LINK_SEARCH) return null;
      return readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  }

  /** The owner, which must exist. A document belongs to a task, a meeting, or a conversation of its own. */
  private async owner(kind: OwnerKind, id: number): Promise<Owner> {
    if (kind === 'task') {
      if (!(await repo.findLiveTask(this.db, id))) throw notFound('That task no longer exists.');
      return { taskId: id, meetingId: null, conversationId: null };
    }
    if (kind === 'meeting') {
      if (!(await repo.findMeeting(this.db, id))) throw notFound('That meeting no longer exists.');
      return { taskId: null, meetingId: id, conversationId: null };
    }
    if (!(await repo.findConversation(this.db, id)))
      throw notFound('That conversation no longer exists.');
    return { taskId: null, meetingId: null, conversationId: id };
  }

  private async find(id: number): Promise<repo.DocumentRow> {
    const document = await repo.findDocument(this.db, id);
    if (!document) throw notFound();
    return document;
  }

  private async refreshAll(rows: repo.DocumentRow[]): Promise<Document[]> {
    const documents: Document[] = [];
    for (const row of rows) documents.push(toDocument(await this.refresh(row)));
    return documents;
  }

  /** Brings the record in step with its file, if the file changed since it was last saved here. */
  private async refresh(document: repo.DocumentRow): Promise<repo.DocumentRow> {
    let stat;
    try {
      stat = statSync(filePath(this.config.dataFolder, document.path, ownerOf(document)));
    } catch {
      return document;
    }
    // The same time the writes here store, so a file saved here never looks changed.
    const changedAt = stat.mtime.getTime();
    if (stat.size === document.size && changedAt <= document.updatedAt.getTime()) return document;
    return this.events
      .afterSave(
        () =>
          repo.updateDocument(this.db, document.id, {
            size: stat.size,
            updatedAt: new Date(Math.max(changedAt, document.updatedAt.getTime())),
          }),
        (row) => (row ? [documentChanged('updated', row)] : []),
      )
      .then((row) => row ?? document);
  }
}

/**
 * Writes a new file, never over one that's there. A name that runs into another file or folder is the caller's to
 * change, so it's a 409 or 400, not a failure of duet-lite.
 */
function writeNew(file: string, content: string): void {
  const runsInto = () =>
    badRequest('That name runs into another document or folder. Choose another one.');
  try {
    mkdirSync(path.dirname(file), { recursive: true });
  } catch (error) {
    // A file where a folder of the name should be.
    if (
      ['EEXIST', 'ENOTDIR', 'ENAMETOOLONG'].includes(String((error as NodeJS.ErrnoException).code))
    ) {
      throw runsInto();
    }
    throw error;
  }
  try {
    // `wx`: never over a file that appeared meanwhile.
    writeFileSync(file, content, { flag: 'wx' });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw alreadyThere();
    if (code === 'EISDIR' || code === 'ENAMETOOLONG') throw runsInto();
    throw error;
  }
}

/** Where a document belongs, from its row: exactly one of the three is set. */
function ownerOf(document: repo.DocumentRow): Owner {
  if (document.taskId !== null)
    return { taskId: document.taskId, meetingId: null, conversationId: null };
  if (document.meetingId !== null)
    return { taskId: null, meetingId: document.meetingId, conversationId: null };
  return { taskId: null, meetingId: null, conversationId: document.conversationId ?? 0 };
}

function toDocument(row: repo.DocumentRow): Document {
  return {
    id: row.id,
    taskId: row.taskId,
    meetingId: row.meetingId,
    conversationId: row.conversationId,
    kind: row.kind as DocumentKind,
    name: row.name,
    mediaType: row.mediaType,
    size: row.size,
    isText: row.isText,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function documentChanged(change: 'created' | 'updated' | 'deleted', row: repo.DocumentRow) {
  return changed({
    change,
    resource: 'document',
    id: row.id,
    taskId: row.taskId,
    meetingId: row.meetingId,
    conversationId: row.conversationId,
  });
}

const textSource = (text: string, at: Date): Source => ({
  text,
  at,
  messageId: null,
  documentId: null,
});
const badRequest = (message: string) => new ApiError(400, 'bad_request', message);
const notFound = (message = 'That document no longer exists.') =>
  new ApiError(404, 'not_found', message);
const alreadyThere = () =>
  new ApiError(409, 'conflict', 'There’s already a document by that name.');
