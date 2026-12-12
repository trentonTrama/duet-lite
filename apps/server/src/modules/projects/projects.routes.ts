import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { getContextFile, listContextFiles } from './context-files.ts';
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
} from './projects.service.ts';

export function projectRoutes(db: Database, events: Events) {
  return {
    listProjects: async (_request, reply) => {
      reply.code(200).send(await listProjects(db));
    },
    createProject: async (request, reply) => {
      reply.code(201).send(await createProject(db, events, request.body));
    },
    getProject: async (request, reply) => {
      reply.code(200).send(await getProject(db, request.params.projectId));
    },
    updateProject: async (request, reply) => {
      reply.code(200).send(await updateProject(db, events, request.params.projectId, request.body));
    },
    deleteProject: async (request, reply) => {
      await deleteProject(db, events, request.params.projectId);
      reply.code(204).send();
    },
    listContextFiles: async (request, reply) => {
      reply.code(200).send(await listContextFiles(db, request.params.projectId));
    },
    getContextFile: async (request, reply) => {
      const { projectId, path } = request.params;
      reply.code(200).send(await getContextFile(db, projectId, path));
    },
  } satisfies Handlers;
}
