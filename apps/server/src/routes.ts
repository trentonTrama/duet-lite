// Every module's handlers. A workstream adds its module here and takes its tag off NOT_BUILT_TAGS.
import type { Config } from './config.ts';
import type { Database } from './db/database.ts';
import type { Events } from './http/events.ts';
import type { Handlers } from './http/handlers.ts';
import { appRoutes } from './modules/app/app.routes.ts';
import { type CalendarReader, noCalendar } from './modules/meetings/calendar.ts';
import { meetingsRoutes } from './modules/meetings/meetings.routes.ts';

export const NOT_BUILT_TAGS = [
  'projects',
  'tasks',
  'plan',
  'agendas',
  'conversations',
  'documents',
  'runs',
  'approvals',
  'schedules',
  'prompts',
  'memories',
] as const;

/** What reaches outside duet-lite, so tests can replace it. */
export interface Outside {
  calendar: CalendarReader;
}

export function routes(
  config: Config,
  db: Database,
  events: Events,
  outside: Outside = { calendar: noCalendar },
): Handlers {
  return {
    ...appRoutes(config, db, events),
    ...meetingsRoutes(db, events, outside.calendar),
    streamEvents: events.stream,
  };
}
