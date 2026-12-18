// HTTP in and out for people. Their meetings, action items and conversations come from the modules that own them.
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { listPersonActionItems } from '../agendas/action-items.service.ts';
import { conversationsService } from '../conversations/conversations.service.ts';
import { listPersonMeetings } from '../meetings/meetings.service.ts';
import {
  createPerson,
  deletePerson,
  getPerson,
  listMeetingPeople,
  listPeople,
  mustFindPerson,
  updatePerson,
} from './people.service.ts';

export function peopleRoutes(db: Database, events: Events) {
  const conversations = conversationsService(db, events);
  return {
    listPeople: async (request, reply) => {
      reply.code(200).send(await listPeople(db, request.query?.search));
    },
    createPerson: async (request, reply) => {
      reply.code(201).send(await createPerson(db, events, request.body));
    },
    listMeetingPeople: async (request, reply) => {
      reply.code(200).send(await listMeetingPeople(db, request.params.meetingId));
    },
    getPerson: async (request, reply) => {
      reply.code(200).send(await getPerson(db, request.params.personId));
    },
    updatePerson: async (request, reply) => {
      const { params, body } = request;
      reply.code(200).send(await updatePerson(db, events, params.personId, body));
    },
    deletePerson: async (request, reply) => {
      await deletePerson(db, events, request.params.personId);
      reply.code(204).send();
    },
    listPersonMeetings: async (request, reply) => {
      await mustFindPerson(db, request.params.personId);
      reply.code(200).send(await listPersonMeetings(db, request.params.personId));
    },
    listPersonActionItems: async (request, reply) => {
      await mustFindPerson(db, request.params.personId);
      reply.code(200).send(await listPersonActionItems(db, request.params.personId));
    },
    listPersonConversations: async (request, reply) => {
      await mustFindPerson(db, request.params.personId);
      reply.code(200).send(await conversations.listTagged('person', request.params.personId));
    },
  } satisfies Handlers;
}
