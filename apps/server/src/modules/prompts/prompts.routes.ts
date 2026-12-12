import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import {
  createPrompt,
  deletePrompt,
  getPrompt,
  listPrompts,
  updatePrompt,
} from './prompts.service.ts';

export function promptRoutes(db: Database, events: Events) {
  return {
    listPrompts: async (_request, reply) => {
      reply.code(200).send(await listPrompts(db));
    },
    createPrompt: async (request, reply) => {
      reply.code(201).send(await createPrompt(db, events, request.body));
    },
    getPrompt: async (request, reply) => {
      reply.code(200).send(await getPrompt(db, request.params.promptId));
    },
    updatePrompt: async (request, reply) => {
      reply.code(200).send(await updatePrompt(db, events, request.params.promptId, request.body));
    },
    deletePrompt: async (request, reply) => {
      await deletePrompt(db, events, request.params.promptId);
      reply.code(204).send();
    },
  } satisfies Handlers;
}
