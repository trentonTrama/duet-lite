// HTTP in and out for conversations. The rules are in the service.
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { agentsService } from './agents.service.ts';
import { conversationsService } from './conversations.service.ts';
import { type Answerer, messagesService } from './messages.service.ts';

export function conversationRoutes(
  db: Database,
  events: Events,
  answerer: Answerer,
  deleting?: (conversationId: number) => Promise<void>,
) {
  const conversations = conversationsService(db, events, answerer, deleting);
  const messages = messagesService(db, events, answerer);
  const agents = agentsService(db, events);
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
    listAgents: async (_request, reply) => {
      reply.code(200).send(await agents.list());
    },
    createAgent: async (request, reply) => {
      reply.code(201).send(await agents.create(request.body));
    },
    getAgent: async (request, reply) => {
      reply.code(200).send(await agents.get(request.params.agentId));
    },
    updateAgent: async (request, reply) => {
      reply.code(200).send(await agents.update(request.params.agentId, request.body));
    },
    deleteAgent: async (request, reply) => {
      await agents.remove(request.params.agentId);
      reply.code(204).send();
    },
  } satisfies Handlers;
}
