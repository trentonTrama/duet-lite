import type { Config } from '../../config.ts';
import { notBuilt, type Handlers } from '../../http/handlers.ts';
import { appInfo, health } from './app.service.ts';

export function appRoutes(config: Config) {
  return {
    getHealth: (_request, reply) => {
      reply.code(200).send(health());
    },
    getAppInfo: (_request, reply) => {
      reply.code(200).send(appInfo(config));
    },
    // Settings are kept in the database, which comes next in #34.
    getSettings: notBuilt,
    updateSettings: notBuilt,
  } satisfies Handlers;
}
