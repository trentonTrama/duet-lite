// HTTP in and out for conversations. The rules are in the service.
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import { notBuilt, type Handlers } from '../../http/handlers.ts';
import { conversationsService } from './conversations.service.ts';
import { messagesService } from './messages.service.ts';

export function conversationRoutes(db: Database, events: Events) {
  const conversations = conversationsService(db, events);
  const messages = messagesService(db, events);
  return {
    listConversations: async (request, reply) => {
      reply.code(200).send(await conversations.list(request.query?.isArchived));
    },
    createConversation: async (request, reply) => {
      reply.code(201).send(await conversations.create(request.caller, request.body));
    },
    listTaskConversations: async (request, reply) => {
      reply.code(200).send(await conversations.listForTask(request.params.taskId));
    },
    createTaskConversation: async (request, reply) => {
      const { caller, params, body } = request;
      reply.code(201).send(await conversations.createForTask(caller, params.taskId, body));
    },
    listMeetingConversations: async (request, reply) => {
      reply.code(200).send(await conversations.listForMeeting(request.params.meetingId));
    },
    createMeetingConversation: async (request, reply) => {
      const { caller, params, body } = request;
      reply.code(201).send(await conversations.createForMeeting(caller, params.meetingId, body));
    },
    listProjectConversations: async (request, reply) => {
      reply.code(200).send(await conversations.listForProject(request.params.projectId));
    },
    getConversation: async (request, reply) => {
      reply.code(200).send(await conversations.get(request.params.conversationId));
    },
    updateConversation: async (request, reply) => {
      const { params, body } = request;
      reply.code(200).send(await conversations.update(params.conversationId, body));
    },
    deleteConversation: async (request, reply) => {
      await conversations.remove(request.params.conversationId);
      reply.code(204).send();
    },
    // The rest of the tag, in the PRs that follow (#36).
    listConversationMessages: async (request, reply) => {
      reply.code(200).send(await messages.list(request.params.conversationId));
    },
    createMessage: async (request, reply) => {
      const { caller, params, body } = request;
      reply.code(201).send(await messages.create(caller, params.conversationId, body));
    },
    getMessage: async (request, reply) => {
      reply.code(200).send(await messages.get(request.params.messageId));
    },
    deleteMessage: async (request, reply) => {
      await messages.remove(request.params.messageId);
      reply.code(204).send();
    },
    listAgents: notBuilt,
    createAgent: notBuilt,
    getAgent: notBuilt,
    updateAgent: notBuilt,
    deleteAgent: notBuilt,
  } satisfies Handlers;
}
