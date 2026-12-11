// Every module's handlers. A workstream adds its module here and takes its tag off NOT_BUILT_TAGS.
import type { Config } from './config.ts';
import type { Database } from './db/database.ts';
import type { Handlers } from './http/handlers.ts';
import { appRoutes } from './modules/app/app.routes.ts';

export const NOT_BUILT_TAGS = [
  'events',
  'projects',
  'tasks',
  'plan',
  'meetings',
  'agendas',
  'conversations',
  'documents',
  'runs',
  'approvals',
  'schedules',
  'prompts',
  'memories',
] as const;

export function routes(config: Config, db: Database): Handlers {
  return { ...appRoutes(config, db) };
}
