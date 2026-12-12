// Every module's handlers. A workstream adds its module here and takes its tag off NOT_BUILT_TAGS.
import type { Config } from './config.ts';
import type { Database } from './db/database.ts';
import type { Events } from './http/events.ts';
import type { Handlers } from './http/handlers.ts';
import { appRoutes } from './modules/app/app.routes.ts';
import { conversationRoutes } from './modules/conversations/conversations.routes.ts';
import { documentsRoutes } from './modules/documents/documents.routes.ts';
import { planRoutes } from './modules/plan/plan.routes.ts';
import { tasksRoutes } from './modules/tasks/tasks.routes.ts';

export const NOT_BUILT_TAGS = [
  'projects',
  'meetings',
  'agendas',
  'runs',
  'approvals',
  'schedules',
  'prompts',
  'memories',
] as const;

export function routes(config: Config, db: Database, events: Events): Handlers {
  return {
    ...appRoutes(config, db, events),
    ...conversationRoutes(db, events),
    ...tasksRoutes(config, db, events),
    ...planRoutes(config, db, events),
    ...documentsRoutes(config, db, events),
    streamEvents: events.stream,
  };
}
