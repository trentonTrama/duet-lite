// Documents and web links over HTTP. No rules here: they're in the service.
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { DocumentsService } from './documents.service.ts';

export function documentsRoutes(config: Config, db: Database, events: Events) {
  const documents = new DocumentsService(config, db, events);
  return {
    listDocuments: async (request, reply) => {
      reply.code(200).send(await documents.list(request.query?.kind));
    },
    listTaskDocuments: async (request, reply) => {
      reply.code(200).send(await documents.listFor('task', request.params.taskId));
    },
    createTaskDocument: async (request, reply) => {
      reply.code(201).send(await documents.create('task', request.params.taskId, request.body));
    },
    listMeetingDocuments: async (request, reply) => {
      reply.code(200).send(await documents.listFor('meeting', request.params.meetingId));
    },
    createMeetingDocument: async (request, reply) => {
      reply
        .code(201)
        .send(await documents.create('meeting', request.params.meetingId, request.body));
    },
    listConversationDocuments: async (request, reply) => {
      reply.code(200).send(await documents.listFor('conversation', request.params.conversationId));
    },
    createConversationDocument: async (request, reply) => {
      const { conversationId } = request.params;
      reply.code(201).send(await documents.create('conversation', conversationId, request.body));
    },
    getDocument: async (request, reply) => {
      reply.code(200).send(await documents.get(request.params.documentId));
    },
    updateDocument: async (request, reply) => {
      reply.code(200).send(await documents.update(request.params.documentId, request.body));
    },
    deleteDocument: async (request, reply) => {
      await documents.delete(request.params.documentId);
      reply.code(204).send();
    },
    getDocumentContent: async (request, reply) => {
      const { body, mediaType, isText } = await documents.content(request.params.documentId);
      // The file is whatever Claude or a website wrote. It must never run as the app: no sniffing, no scripts, and
      // a sandbox even if it's HTML opened on its own.
      reply
        .code(200)
        .header('X-Content-Type-Options', 'nosniff')
        .header(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
        )
        .type(isText ? `${mediaType}; charset=utf-8` : mediaType)
        // The contract types it as a string; a file can be binary, so its bytes go as they are.
        .send(body as never);
    },
    listTaskWebLinks: async (request, reply) => {
      reply.code(200).send(await documents.webLinks('task', request.params.taskId));
    },
    listMeetingWebLinks: async (request, reply) => {
      reply.code(200).send(await documents.webLinks('meeting', request.params.meetingId));
    },
    listConversationWebLinks: async (request, reply) => {
      reply.code(200).send(await documents.webLinks('conversation', request.params.conversationId));
    },
  } satisfies Handlers;
}
