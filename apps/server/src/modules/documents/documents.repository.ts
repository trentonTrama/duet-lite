// The only place documents touch the database, and where web links find the text they're read from.
import type { Database } from '../../db/database.ts';
import { Prisma } from '../../generated/prisma/client.ts';
import { deleteTagsOf } from '../conversations/tags.service.ts';

export type DocumentRow = NonNullable<Awaited<ReturnType<typeof findDocument>>>;

const newestFirst = [
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.DocumentOrderByWithRelationInput[];

export function findDocuments(db: Database, where: Prisma.DocumentWhereInput) {
  // A task that's deleted keeps its row, but its documents are deleted with it.
  return db.document.findMany({ where, orderBy: newestFirst });
}

export function findDocument(db: Database, id: number) {
  return db.document.findUnique({ where: { id } });
}

/** The new document, or null if one at that path was just added: the unique key catches two at once. */
export async function createDocument(db: Database, data: Prisma.DocumentUncheckedCreateInput) {
  try {
    return await db.document.create({ data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      return null;
    throw error;
  }
}

/** Null if it was deleted meanwhile. */
export async function updateDocument(
  db: Database,
  id: number,
  data: Prisma.DocumentUncheckedUpdateInput,
) {
  // update, not updateMany: it keeps an `updatedAt` it's given, which is the file's own time.
  try {
    return await db.document.update({ where: { id }, data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
      return null;
    throw error;
  }
}

/**
 * Deletes a document and the tags on it, which name it by kind and id and so can't go with it on their own. Null if
 * it was deleted meanwhile; else it, and the conversations whose tags changed.
 */
export function deleteDocument(db: Database, id: number) {
  return db.$transaction(async (tx) => {
    const retagged = await deleteTagsOf(tx, 'document', [id]);
    const document = await tx.document.findUnique({ where: { id } });
    if (!document) return null;
    await tx.document.delete({ where: { id } });
    return { document, retagged };
  });
}

// Owners

export function findLiveTask(db: Database, id: number) {
  return db.task.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, description: true, updatedAt: true },
  });
}

export function findMeeting(db: Database, id: number) {
  return db.meeting.findUnique({
    where: { id },
    select: { id: true, description: true, syncedDescription: true, updatedAt: true },
  });
}

export function findConversation(db: Database, id: number) {
  return db.conversation.findUnique({
    where: { id },
    select: { id: true, taskId: true, meetingId: true },
  });
}

/** The messages in an owner's conversations, or in one conversation, newest first. */
export function findMessages(db: Database, where: Prisma.ConversationWhereInput) {
  return db.message.findMany({
    where: { conversation: where },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, body: true, createdAt: true },
  });
}

export function findDocumentByPath(db: Database, stored: string) {
  return db.document.findUnique({ where: { path: stored } });
}

/** The documents in a folder that went away, and their tags: the folder's own path, from the data folder. */
export function deleteDocumentsUnder(db: Database, folder: string) {
  return db.$transaction(async (tx) => {
    const documents = await tx.document.findMany({ where: { path: { startsWith: `${folder}/` } } });
    const ids = documents.map((document) => document.id);
    const retagged = await deleteTagsOf(tx, 'document', ids);
    await tx.document.deleteMany({ where: { id: { in: ids } } });
    return { documents, retagged };
  });
}
