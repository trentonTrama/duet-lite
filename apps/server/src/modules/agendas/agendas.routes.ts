import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import { notBuilt, type Handlers } from '../../http/handlers.ts';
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
    // Action items: the next item of #39.
    listActionItems: notBuilt,
    listAgendaActionItems: notBuilt,
    createActionItem: notBuilt,
    listAgendaItemActionItems: notBuilt,
    listMeetingActionItems: notBuilt,
    listTaskActionItems: notBuilt,
    getActionItem: notBuilt,
    updateActionItem: notBuilt,
    deleteActionItem: notBuilt,
  } satisfies Handlers;
}
