// A server on a fresh database, called as the app, a run or anyone, for tests of one module's operations.
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zError } from '@duet-lite/contract/zod';
import type { CalendarReader } from '../src/modules/meetings/calendar.ts';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { testDatabase } from './database.ts';

type As = 'app' | 'anyone' | { run: string };

/** Events that also keeps each one it sends, as the app would hear it. */
class HeardEvents extends Events {
  readonly sent: ServerEvent[] = [];

  override afterSave<T>(save: () => Promise<T>, eventsOf: (saved: T) => ServerEvent[]) {
    return super.afterSave(save, (saved) => {
      const sent = eventsOf(saved);
      this.sent.push(...sent);
      return sent;
    });
  }
}

export async function testApi({ calendar }: { calendar?: CalendarReader } = {}) {
  const { config, db } = await testDatabase();
  const tokens = new Tokens();
  const events = new HeardEvents();
  const app = await buildServer(config, db, { tokens, events, ...(calendar && { calendar }) });
  beforeAll(() => app.ready());
  afterAll(() => app.close());

  /** A request from the app on this computer, unless `as` says otherwise. */
  async function call(options: InjectOptions & { as?: As }) {
    const { as = 'app', headers, ...rest } = options;
    const credentials =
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
