import type { Database } from '../../db/database.ts';
import type { Handlers } from '../../http/handlers.ts';
import { getSpend } from './spend.service.ts';

export function spendRoutes(db: Database) {
  return {
    getSpend: async (request, reply) => {
      reply.code(200).send(await getSpend(db, request.query?.since));
    },
  } satisfies Handlers;
}
