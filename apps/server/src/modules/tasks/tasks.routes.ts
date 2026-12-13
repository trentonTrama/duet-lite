// Tasks and task links over HTTP. No rules here: they're in the services.
import type { FastifyRequest } from 'fastify';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { TaskLinksService } from './task-links.service.ts';
import { type Asker, type TaskHooks, TasksService } from './tasks.service.ts';

const askerOf = ({ caller }: FastifyRequest): Asker => ({
  runId: caller.kind === 'run' ? caller.runId : null,
});

export function tasksRoutes(config: Config, db: Database, events: Events, hooks: TaskHooks) {
  const tasks = new TasksService(config, db, events, hooks);
  const links = new TaskLinksService(db, events, tasks);
  return {
    listTasks: async (request, reply) => {
      const status = request.query?.status;
      reply.code(200).send(await tasks.list(status ? { status } : {}));
    },
    createTask: async (request, reply) => {
      reply.code(201).send(await tasks.create(request.body, askerOf(request)));
    },
    listProjectTasks: async (request, reply) => {
      reply.code(200).send(await tasks.listUnder('project', request.params.projectId));
    },
    listSubtasks: async (request, reply) => {
      reply.code(200).send(await tasks.listSubtasks(request.params.taskId));
    },
    listConversationTasks: async (request, reply) => {
      reply.code(200).send(await tasks.listUnder('conversation', request.params.conversationId));
    },
    listScheduleTasks: async (request, reply) => {
      reply.code(200).send(await tasks.listUnder('schedule', request.params.scheduleId));
    },
    getTask: async (request, reply) => {
      reply.code(200).send(await tasks.get(request.params.taskId));
    },
    updateTask: async (request, reply) => {
      reply.code(200).send(await tasks.update(request.params.taskId, request.body));
    },
    deleteTask: async (request, reply) => {
      await tasks.delete(request.params.taskId);
      reply.code(204).send();
    },
    listTaskTaskLinks: async (request, reply) => {
      reply.code(200).send(await links.list(request.params.taskId));
    },
    createTaskLink: async (request, reply) => {
      reply.code(201).send(await links.create(request.params.taskId, request.body.relatedTaskId));
    },
    deleteTaskLink: async (request, reply) => {
      await links.delete(request.params.taskLinkId);
      reply.code(204).send();
    },
  } satisfies Handlers;
}
