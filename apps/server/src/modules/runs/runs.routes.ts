import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Handlers } from '../../http/handlers.ts';
import type { RunQueue } from '../../runner/runner.ts';
import { getRun, listRuns, listRunsOf, readRunLog } from './runs.service.ts';
import type { ConversationRuns } from './conversation-runs.ts';
import type { MeetingRuns } from './meeting-runs.ts';
import { runScheduleNow } from './schedule-runs.ts';
import type { TaskRuns } from './task-runs.ts';

export function runsRoutes(
  config: Config,
  db: Database,
  queue: RunQueue,
  work: { tasks: TaskRuns; conversations: ConversationRuns; meetings: MeetingRuns },
) {
  return {
    listRuns: async (request, reply) => {
      reply.code(200).send(await listRuns(db, request.query?.status));
    },
    listTaskRuns: async (request, reply) => {
      reply.code(200).send(await listRunsOf(db, 'task', request.params.taskId));
    },
    listMeetingRuns: async (request, reply) => {
      reply.code(200).send(await listRunsOf(db, 'meeting', request.params.meetingId));
    },
    listConversationRuns: async (request, reply) => {
      reply.code(200).send(await listRunsOf(db, 'conversation', request.params.conversationId));
    },
    listScheduleRuns: async (request, reply) => {
      reply.code(200).send(await listRunsOf(db, 'schedule', request.params.scheduleId));
    },
    getRun: async (request, reply) => {
      reply.code(200).send(await getRun(db, request.params.runId));
    },
    updateRun: async (request, reply) => {
      reply.code(200).send(await queue.stop(request.params.runId));
    },
    getRunLog: async (request, reply) => {
      reply.code(200).send(await readRunLog(config, db, request.params.runId));
    },
    createTaskRun: async (request, reply) => {
      reply.code(201).send(await work.tasks.start(request.params.taskId, request.body));
    },
    createConversationRun: async (request, reply) => {
      const { conversationId } = request.params;
      reply.code(201).send(await work.conversations.start(conversationId, request.body));
    },
    createScheduleRun: async (request, reply) => {
      reply.code(201).send(await runScheduleNow(db, queue, request.params.scheduleId));
    },
    createMeetingRun: async (request, reply) => {
      reply.code(201).send(await work.meetings.start(request.params.meetingId, request.body));
    },
  } satisfies Handlers;
}
