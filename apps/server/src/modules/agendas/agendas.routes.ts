import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import * as actions from './action-items.service.ts';
import * as agendas from './agendas.service.ts';

export function agendasRoutes(db: Database, events: Events) {
  return {
    listMeetingAgendas: async (request, reply) => {
      reply.code(200).send(await agendas.listMeetingAgendas(db, request.params.meetingId));
    },
    createAgenda: async (request, reply) => {
      const { meetingId } = request.params;
      const agenda = await agendas.createAgenda(
        db,
        events,
        request.caller,
        meetingId,
        request.body,
      );
      reply.code(201).send(agenda);
    },
    getAgenda: async (request, reply) => {
      reply.code(200).send(await agendas.getAgenda(db, request.params.agendaId));
    },
    updateAgenda: async (request, reply) => {
      const { agendaId } = request.params;
      reply.code(200).send(await agendas.updateAgenda(db, events, agendaId, request.body));
    },
    deleteAgenda: async (request, reply) => {
      await agendas.deleteAgenda(db, events, request.params.agendaId);
      reply.code(204).send();
    },
    listAgendaAgendaItems: async (request, reply) => {
      reply.code(200).send(await agendas.listItems(db, request.params.agendaId));
    },
    createAgendaItem: async (request, reply) => {
      const { agendaId } = request.params;
      const item = await agendas.createItem(db, events, request.caller, agendaId, request.body);
      reply.code(201).send(item);
    },
    getAgendaItem: async (request, reply) => {
      reply.code(200).send(await agendas.getItem(db, request.params.agendaItemId));
    },
    updateAgendaItem: async (request, reply) => {
      const { agendaItemId } = request.params;
      const item = await agendas.updateItem(db, events, request.caller, agendaItemId, request.body);
      reply.code(200).send(item);
    },
    deleteAgendaItem: async (request, reply) => {
      await agendas.deleteItem(db, events, request.params.agendaItemId);
      reply.code(204).send();
    },
    listActionItems: async (request, reply) => {
      reply.code(200).send(await actions.listActionItems(db, request.query?.status));
    },
    listAgendaActionItems: async (request, reply) => {
      reply.code(200).send(await actions.listAgendaActionItems(db, request.params.agendaId));
    },
    createActionItem: async (request, reply) => {
      const { agendaId } = request.params;
      const item = await actions.createActionItem(
        db,
        events,
        request.caller,
        agendaId,
        request.body,
      );
      reply.code(201).send(item);
    },
    listAgendaItemActionItems: async (request, reply) => {
      const { agendaItemId } = request.params;
      reply.code(200).send(await actions.listAgendaItemActionItems(db, agendaItemId));
    },
    listMeetingActionItems: async (request, reply) => {
      reply.code(200).send(await actions.listMeetingActionItems(db, request.params.meetingId));
    },
    listTaskActionItems: async (request, reply) => {
      reply.code(200).send(await actions.listTaskActionItems(db, request.params.taskId));
    },
    getActionItem: async (request, reply) => {
      reply.code(200).send(await actions.getActionItem(db, request.params.actionItemId));
    },
    updateActionItem: async (request, reply) => {
      const { actionItemId } = request.params;
      reply.code(200).send(await actions.updateActionItem(db, events, actionItemId, request.body));
    },
    deleteActionItem: async (request, reply) => {
      await actions.deleteActionItem(db, events, request.params.actionItemId);
      reply.code(204).send();
    },
  } satisfies Handlers;
}
