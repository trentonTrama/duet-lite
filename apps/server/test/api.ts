// A server on the spec's example data, for testing a module through its API: who calls, and what events it sent.
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zError } from '@duet-lite/contract/zod';
import { seedDatabase } from '../scripts/seed-data.ts';
import type { CalendarReader } from '../src/modules/meetings/calendar.ts';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner, type RunnerOptions } from '../src/runner/runner.ts';
import { afterExplicitIds, testDatabase } from './database.ts';

/** Keeps every event it sends, so a test can see them without opening a stream. */
class RecordedEvents extends Events {
  sent: ServerEvent[] = [];

  override afterSave<T>(save: () => Promise<T>, eventsOf: (saved: T) => ServerEvent[]) {
    return super.afterSave(save, (saved) => {
      const events = eventsOf(saved);
      this.sent.push(...events);
      return events;
    });
  }

  /** What was sent since the last call. */
  take(): ServerEvent[] {
    return this.sent.splice(0);
  }
}

// These servers test the API, not Claude: a message or task still adds its run, but no run starts, so no run
// finishing later sends an event or changes a row behind a test's back (task-runs.test.ts tests the runs).
async function closedRunner(options: RunnerOptions) {
  const runner = new Runner(options);
  await runner.close();
  return runner;
}

export type As = 'app' | 'anyone' | { run: string };

export async function seededApi() {
  const { db, config, folder } = await testDatabase();
  await seedDatabase(db);
  await afterExplicitIds(db);
  const tokens = new Tokens();
  const events = new RecordedEvents();
  const runner = await closedRunner({ config, db, events, tokens });
  const app = await buildServer(config, db, { tokens, events, runner });
  beforeAll(() => app.ready());
  afterAll(() => app.close());

  /** A request from the app on this computer, unless `as` says otherwise. */
  function call(options: InjectOptions & { as?: As }) {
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
  }

  return { db, folder, tokens, events, call };
}

/** A server on a fresh, empty database, with a fake calendar if a test passes one. */
export async function testApi({ calendar }: { calendar?: CalendarReader } = {}) {
  const { config, db } = await testDatabase();
  const tokens = new Tokens();
  const events = new RecordedEvents();
  const runner = await closedRunner({ config, db, events, tokens });
  const app = await buildServer(config, db, {
    tokens,
    events,
    runner,
    ...(calendar && { calendar }),
  });
  beforeAll(() => app.ready());
  afterAll(() => app.close());

  /** A request from the app on this computer, unless `as` says otherwise. */
  function call(options: InjectOptions & { as?: As }) {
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
  }

  return { db, tokens, sent: events.sent, call };
}

export function expectError(
  response: { statusCode: number; json: () => unknown },
  status: number,
  code: string,
) {
  expect(response.statusCode).toBe(status);
  expect(zError.parse(response.json()).error.code).toBe(code);
}
