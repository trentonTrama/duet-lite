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
import { peopleRoutes } from './modules/people/people.routes.ts';
import { planRoutes } from './modules/plan/plan.routes.ts';
import { projectRoutes } from './modules/projects/projects.routes.ts';
import { promptRoutes } from './modules/prompts/prompts.routes.ts';
import { ConversationRuns } from './modules/runs/conversation-runs.ts';
import { MeetingRuns } from './modules/runs/meeting-runs.ts';
import { runsRoutes } from './modules/runs/runs.routes.ts';
import { type SavedMessage, TaskRuns } from './modules/runs/task-runs.ts';
import { scheduleRoutes } from './modules/schedules/schedules.routes.ts';
import { spendRoutes } from './modules/spend/spend.routes.ts';
import { tasksRoutes } from './modules/tasks/tasks.routes.ts';
import type { RunQueue } from './runner/runner.ts';

/** What Claude does in each place it works. */
export interface RunPlaces {
  tasks: TaskRuns;
  conversations: ConversationRuns;
  meetings: MeetingRuns;
}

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
  /** What Claude does on a task, and in a conversation standing alone. The server registers their runs' kinds. */
  work: RunPlaces = {
    tasks: new TaskRuns(config, db, events, runs),
    conversations: new ConversationRuns(config, db, events, runs),
    meetings: new MeetingRuns(config, db, events, runs),
  },
): Handlers {
  const { tasks: taskRuns, conversations: conversationRuns, meetings: meetingRuns } = work;
  const taskHooks = {
    added: (taskId: number) => taskRuns.added(taskId),
    closed: (taskId: number) => taskRuns.closed(taskId),
    deleting: (taskId: number) => runs.stopAllOn({ taskId }),
  };
  // Each answers only the conversations that are its own.
  const answerer = {
    answer: async (message: SavedMessage) => {
      await taskRuns.answer(message);
      await conversationRuns.answer(message);
      await meetingRuns.answer(message);
    },
  };
  return {
    ...appRoutes(config, db, events),
    ...conversationRoutes(db, events, answerer, (conversationId) =>
      runs.stopAllOn({ conversationId }),
    ),
    ...tasksRoutes(config, db, events, taskHooks),
    ...planRoutes(config, db, events),
    ...documentsRoutes(config, db, events),
    ...projectRoutes(db, events),
    ...memoryRoutes(db, events),
    ...peopleRoutes(db, events),
    ...promptRoutes(db, events),
    ...scheduleRoutes(config, db, events),
    ...meetingsRoutes(db, events, outside.calendar, (meetingId) => runs.stopAllOn({ meetingId })),
    ...agendasRoutes(db, events),
    ...runsRoutes(config, db, runs, work),
    ...spendRoutes(db),
    ...approvalsRoutes(db, events, runs),
    streamEvents: events.stream,
  };
}
