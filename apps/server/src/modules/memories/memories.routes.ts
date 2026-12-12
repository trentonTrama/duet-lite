import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import {
  createMemory,
  deleteMemory,
  getMemory,
  listMemories,
  listProjectMemories,
  updateMemory,
} from './memories.service.ts';
import { memoryPreview } from './memory-preview.ts';

export function memoryRoutes(db: Database, events: Events) {
  return {
    listMemories: async (request, reply) => {
      reply.code(200).send(await listMemories(db, request.query?.search));
    },
    createMemory: async (request, reply) => {
      reply.code(201).send(await createMemory(db, events, request.caller, request.body));
    },
    listProjectMemories: async (request, reply) => {
      reply.code(200).send(await listProjectMemories(db, request.params.projectId));
    },
    getMemory: async (request, reply) => {
      reply.code(200).send(await getMemory(db, request.params.memoryId));
    },
    updateMemory: async (request, reply) => {
      const { memoryId } = request.params;
      reply.code(200).send(await updateMemory(db, events, request.caller, memoryId, request.body));
    },
    deleteMemory: async (request, reply) => {
      await deleteMemory(db, events, request.params.memoryId);
      reply.code(204).send();
    },
    getMemoryPreview: async (request, reply) => {
      reply.code(200).send(await memoryPreview(db, request.query ?? {}));
    },
  } satisfies Handlers;
}
