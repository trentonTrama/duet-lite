import Fastify, { type FastifyInstance, type RouteOptions } from 'fastify';
import openapiGlue from 'fastify-openapi-glue';
import type { Config } from '../config.ts';
import type { Database } from '../db/database.ts';
import { approvedCallWork } from '../modules/approvals/approved-call.work.ts';
import type { CalendarReader } from '../modules/meetings/calendar.ts';
import { CalendarRuns } from '../modules/runs/calendar-runs.ts';
import { TaskRuns } from '../modules/runs/task-runs.ts';
import { ConversationRuns } from '../modules/runs/conversation-runs.ts';
import { MeetingRuns } from '../modules/runs/meeting-runs.ts';
import { registerSchedule } from '../modules/runs/schedule-runs.ts';
import { NOT_BUILT_TAGS, routes } from '../routes.ts';
import { Runner } from '../runner/runner.ts';
import { answerFrameworkError, registerErrorHandlers } from './errors.ts';
import { Events } from './events.ts';
import { registerGuard, requireCaller } from './guard.ts';
import { resolveHandlers } from './handlers.ts';
import { callerRulesOf, operationsOf, readSpec } from './spec.ts';
import { Tokens } from './tokens.ts';
import { registerWeb } from './web.ts';

/** The spec's limit for any request. */
const BODY_LIMIT = 8 * 1024 * 1024;

export async function buildServer(
  config: Config,
  db: Database,
  {
    logger = false,
    tokens = new Tokens(),
    events = new Events(),
    calendar = undefined as CalendarReader | undefined,
    runner = new Runner({ config, db, events, tokens }),
    scheduler = undefined as { stop(): Promise<void> } | undefined,
  } = {},
): Promise<FastifyInstance> {
  runner.register('approved-call', approvedCallWork(config, db, events));
  const work = {
    tasks: new TaskRuns(config, db, events, runner),
    conversations: new ConversationRuns(config, db, events, runner),
    meetings: new MeetingRuns(config, db, events, runner),
  };
  work.tasks.register(runner);
  work.meetings.register(runner);
  // After the task's: it shares their kinds of run.
  work.conversations.register(runner);
  // Last: a schedule's run answers as a reply in the place it posts in.
  registerSchedule(runner, db, events, work.tasks);
  // Claude reads the calendar unless a test reads it some other way.
  const reader = calendar ?? new CalendarRuns(config, db, runner);
  if (reader instanceof CalendarRuns) reader.register(runner);
  const spec = readSpec();
  // Before Fastify starts, so a missing handler or caller rule stops the server instead of failing a request later.
  const handlers = resolveHandlers(
    operationsOf(spec),
    routes(config, db, events, runner, { calendar: reader }, work),
    NOT_BUILT_TAGS,
  );
  const callerRules = callerRulesOf(spec);

  const app = Fastify({ logger, bodyLimit: BODY_LIMIT, frameworkErrors: answerFrameworkError });
  // Fastify reads text/plain bodies too. The API takes JSON only, so anything else gets 415: a text/plain POST is
  // also what another website's form can send without asking first.
  app.removeContentTypeParser('text/plain');
  registerErrorHandlers(app);
  registerGuard(app, { port: config.port, devOrigin: config.devOrigin, tokens });
  // Event streams never end on their own, and closing waits for them. Runs end as `interrupted`.
  app.addHook('preClose', async () => {
    // First, so no schedule starts a run on a runner that's closing.
    await scheduler?.stop();
    await runner.close();
    events.close();
  });
  await app.register(openapiGlue, {
    specification: spec,
    operationResolver: (operationId: string) => {
      const handler = handlers.get(operationId);
      const rule = callerRules.get(operationId);
      if (!handler || !rule) throw new Error(`No handler or caller rule for ${operationId}`);
      // Glue adds these to the route it makes from the spec, which already has its method and URL.
      return { handler, onRequest: requireCaller(rule) } as RouteOptions;
    },
  });
  if (config.webFolder) await registerWeb(app, config.webFolder);
  return app;
}
