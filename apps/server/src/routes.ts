// Every module's handlers. A workstream adds its module here and takes its tag off NOT_BUILT_TAGS.
import type { Config } from './config.ts';
import type { Database } from './db/database.ts';
import type { Events } from './http/events.ts';
import type { Handlers } from './http/handlers.ts';
import { agendasRoutes } from './modules/agendas/agendas.routes.ts';
import { appRoutes } from './modules/app/app.routes.ts';
import { approvalsRoutes } from './modules/approvals/approvals.routes.ts';
import { conversationRoutes } from './modules/conversations/conversations.routes.ts';
import { documentsRoutes } from './modules/documents/documents.routes.ts';
import { type CalendarReader, noCalendar } from './modules/meetings/calendar.ts';
import { meetingsRoutes } from './modules/meetings/meetings.routes.ts';
import { memoryRoutes } from './modules/memories/memories.routes.ts';
import { planRoutes } from './modules/plan/plan.routes.ts';
import { projectRoutes } from './modules/projects/projects.routes.ts';
import { promptRoutes } from './modules/prompts/prompts.routes.ts';
import { runsRoutes } from './modules/runs/runs.routes.ts';
import { TaskRuns } from './modules/runs/task-runs.ts';
import { scheduleRoutes } from './modules/schedules/schedules.routes.ts';
import { tasksRoutes } from './modules/tasks/tasks.routes.ts';
import type { RunQueue } from './runner/runner.ts';

export const NOT_BUILT_TAGS: readonly string[] = [];

/** What reaches outside duet-lite, so tests can replace it. */
export interface Outside {
  calendar: CalendarReader;
}

export function routes(
  config: Config,
  db: Database,
  events: Events,
  runs: RunQueue,
  outside: Outside = { calendar: noCalendar },
  /** What Claude does on a task. The server registers its kinds of run with the runner. */
  taskRuns: TaskRuns = new TaskRuns(config, db, events, runs),
): Handlers {
  const taskHooks = {
    added: (taskId: number) => taskRuns.added(taskId),
    closed: (taskId: number) => taskRuns.closed(taskId),
    deleting: (taskId: number) => runs.stopAllOn({ taskId }),
  };
  return {
    ...appRoutes(config, db, events),
    ...conversationRoutes(db, events, taskRuns),
    ...tasksRoutes(config, db, events, taskHooks),
    ...planRoutes(config, db, events),
    ...documentsRoutes(config, db, events),
    ...projectRoutes(db, events),
    ...memoryRoutes(db, events),
    ...promptRoutes(db, events),
    ...scheduleRoutes(config, db, events),
    ...meetingsRoutes(db, events, outside.calendar),
    ...agendasRoutes(db, events),
    ...runsRoutes(config, db, runs, taskRuns),
    ...approvalsRoutes(db, events, runs),
    streamEvents: events.stream,
  };
}
