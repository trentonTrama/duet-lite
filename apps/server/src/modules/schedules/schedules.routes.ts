import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import {
  createSchedule,
  cronPreview,
  deleteSchedule,
  getSchedule,
  listSchedules,
  updateSchedule,
} from './schedules.service.ts';

export function scheduleRoutes(config: Config, db: Database, events: Events) {
  return {
    listSchedules: async (_request, reply) => {
      reply.code(200).send(await listSchedules(db));
    },
    createSchedule: async (request, reply) => {
      reply.code(201).send(await createSchedule(config, db, events, request.body));
    },
    getSchedule: async (request, reply) => {
      reply.code(200).send(await getSchedule(db, request.params.scheduleId));
    },
    updateSchedule: async (request, reply) => {
      const { scheduleId } = request.params;
      reply.code(200).send(await updateSchedule(config, db, events, scheduleId, request.body));
    },
    deleteSchedule: async (request, reply) => {
      await deleteSchedule(db, events, request.params.scheduleId);
      reply.code(204).send();
    },
    getCronPreview: (request, reply) => {
      reply.code(200).send(cronPreview(request.query.expression));
    },
  } satisfies Handlers;
}
