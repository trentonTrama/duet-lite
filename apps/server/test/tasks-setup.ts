// A server with an empty database for the tasks, plan and documents tests, and a way to call it as the app or a
// run, recording the events it sends.
import type { InjectOptions } from 'fastify';
import { afterAll, expect } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zError } from '@duet-lite/contract/zod';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { testDatabase } from './database.ts';

/** Keeps every event a change sends, so a test can check them. */
class RecordedEvents extends Events {
  sent: ServerEvent[] = [];

  override afterSave<T>(save: () => Promise<T>, eventsOf: (saved: T) => ServerEvent[]) {
    return super.afterSave(save, (saved) => {
      const events = eventsOf(saved);
      this.sent.push(...events);
      return events;
    });
  }

  /** The events sent since the last call. */
  take(): ServerEvent[] {
    return this.sent.splice(0);
  }
}

export async function tasksServer() {
  const { folder, config, db } = await testDatabase({ DUET_CWD: '/work' });
  const tokens = new Tokens();
  const events = new RecordedEvents();
  // These tests are about tasks, not Claude: adding a task still adds its run, but no run starts, so nothing
  // changes behind a test's back (task-runs.test.ts tests the runs).
  const runner = new Runner({ config, db, events, tokens });
  await runner.close();
  const app = await buildServer(config, db, { tokens, events, runner });
  afterAll(() => app.close());

  type As = 'app' | 'anyone' | { run: string };
  const call = (options: InjectOptions & { as?: As }) => {
    const { as = 'app', headers, ...rest } = options;
    const credentials: Record<string, string> =
      as === 'app'
        ? { 'x-duet-token': tokens.app }
        : as === 'anyone'
          ? {}
          : { authorization: `Bearer ${as.run}` };
    return app.inject({
      ...rest,
      headers: { host: `localhost:${config.port}`, ...credentials, ...headers },
    });
  };

  /** Sends a request that must answer `status`, and returns its body. */
  const ok = async <T = Record<string, unknown>>(
    options: InjectOptions & { as?: As },
    status = 200,
  ): Promise<T> => {
    const response = await call(options);
    expect(response.statusCode, response.body).toBe(status);
    return (response.body ? response.json() : undefined) as T;
  };

  const fails = async (options: InjectOptions & { as?: As }, status: number) => {
    const response = await call(options);
    expect(response.statusCode, response.body).toBe(status);
    return zError.parse(response.json()).error;
  };

  /** A running run, with its token: an agent, and a run on whatever `on` says. */
  const startRun = async (on: { taskId?: number; meetingId?: number; conversationId?: number }) => {
    const agent = await db.agent.upsert({
      where: { handle: 'claude' },
      create: { handle: 'claude', name: 'Claude', isBuiltIn: true },
      update: {},
    });
    const run = await db.run.create({
      data: { agentId: agent.id, kind: 'reply', status: 'running', ...on },
    });
    return { run, token: tokens.startRun(run.id) };
  };

  return { folder, config, db, events, call, ok, fails, startRun };
}
