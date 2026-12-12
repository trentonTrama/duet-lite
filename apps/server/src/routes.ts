// Every module's handlers. A workstream adds its module here and takes its tag off NOT_BUILT_TAGS.
import type { Config } from './config.ts';
import type { Database } from './db/database.ts';
import type { Events } from './http/events.ts';
import type { Handlers } from './http/handlers.ts';
import { appRoutes } from './modules/app/app.routes.ts';
import { approvalsRoutes } from './modules/approvals/approvals.routes.ts';
import { runsRoutes } from './modules/runs/runs.routes.ts';
import type { RunQueue } from './runner/runner.ts';

export const NOT_BUILT_TAGS = [
  'projects',
  'tasks',
  'plan',
  'meetings',
  'agendas',
  'conversations',
  'documents',
  'schedules',
  'prompts',
  'memories',
] as const;

export function routes(config: Config, db: Database, events: Events, runs: RunQueue): Handlers {
  return {
    ...appRoutes(config, db, events),
    ...runsRoutes(config, db, runs),
    ...approvalsRoutes(db, events, runs),
    streamEvents: events.stream,
  };
}
