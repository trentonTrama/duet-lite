import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { appInfo, health } from './app.service.ts';
import { changeSettings, readSettings } from './settings.service.ts';

export function appRoutes(config: Config, db: Database, events: Events) {
  return {
    getHealth: (_request, reply) => {
      reply.code(200).send(health());
    },
    getAppInfo: (_request, reply) => {
      reply.code(200).send(appInfo(config));
    },
    getSettings: async (_request, reply) => {
      reply.code(200).send(await readSettings(db));
    },
    updateSettings: async (request, reply) => {
      reply.code(200).send(await changeSettings(db, events, request.body));
    },
  } satisfies Handlers;
}
