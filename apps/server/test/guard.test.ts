// Who may call the API. Ported from the old app's test/api-security.test.js, as far as the new server has the
// operations for it. Protected: a human reviews every change (CLAUDE.md).
import Fastify, { type InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import { zError } from '@duet-lite/contract/zod';
import { loadConfig } from '../src/config.ts';
import { registerErrorHandlers } from '../src/http/errors.ts';
import { registerGuard } from '../src/http/guard.ts';
import { buildServer } from '../src/http/server.ts';
import { callerRulesOf, readSpec } from '../src/http/spec.ts';
import { Tokens } from '../src/http/tokens.ts';
import { testDatabase } from './database.ts';

const tokens = new Tokens();
const runToken = tokens.startRun(7);
const endedRunToken = tokens.startRun(8);
tokens.endRun(8);
const { folder, config, db } = await testDatabase();
const app = await buildServer(config, db, { tokens });
afterAll(() => app.close());

const asApp = { 'x-duet-token': tokens.app };
const asRun = { authorization: `Bearer ${runToken}` };

const call = (options: InjectOptions) =>
  app.inject({ ...options, headers: { host: 'localhost:4320', ...options.headers } });

async function expectStatus(options: InjectOptions, status: number, code?: string) {
  const response = await call(options);
  const label = `${options.method ?? 'GET'} ${typeof options.url === 'string' ? options.url : ''} ${JSON.stringify(options.headers)}`;
  expect(response.statusCode, `${label}: ${response.body}`).toBe(status);
  if (code) expect(zError.parse(response.json()).error.code).toBe(code);
}

// Past the guard, changing the settings answers 200, adding a task 201, deleting a task that isn't there 404, and
// operations that aren't built yet 501, so 403 against those shows what the guard decided.
const settings = {
  method: 'PATCH',
  url: '/api/settings',
  payload: { calendarSyncMinutes: 5 },
} as const;
const approve = {
  method: 'PATCH',
  url: '/api/approvals/1',
  payload: { status: 'approved' },
} as const;
const addTask = {
  method: 'POST',
  url: '/api/tasks',
  payload: { title: 'Book the venue' },
} as const;
const checkTool = {
  method: 'POST',
  url: '/api/tool-checks',
  payload: { tool: 'Read', input: {} },
} as const;

test('answers local callers', async () => {
  await expectStatus({ method: 'GET', url: '/api/health' }, 200);
  await expectStatus(
    { method: 'GET', url: '/api/health', headers: { host: '127.0.0.1:4320' } },
    200,
  );
});

test('refuses requests addressed to another host (DNS rebinding)', async () => {
  for (const host of [
    'evil.example:4320',
    'localhost',
    'localhost:4321',
    '127.0.0.1.evil.example:4320',
  ]) {
    await expectStatus({ method: 'GET', url: '/api/health', headers: { host } }, 403, 'forbidden');
    await expectStatus(
      { method: 'GET', url: '/not-an-address', headers: { host } },
      403,
      'forbidden',
    );
  }
});

test('refuses other websites', async () => {
  // A form on another site: text/plain, its own Origin, no token.
  const forged = {
    method: 'POST',
    url: '/api/tasks',
    payload: JSON.stringify({ title: 'pwned' }),
    headers: {
      'content-type': 'text/plain',
      origin: 'https://evil.example',
      'sec-fetch-site': 'cross-site',
    },
  } as const;
  await expectStatus(forged, 403, 'forbidden');
  for (const origin of [
    'null',
    'http://localhost:1',
    'https://localhost:4320',
    'http://127.0.0.1:5173',
  ]) {
    await expectStatus({ ...addTask, headers: { ...asApp, origin } }, 403, 'forbidden');
  }
  for (const site of ['cross-site', 'same-site']) {
    await expectStatus(
      { method: 'GET', url: '/api/health', headers: { 'sec-fetch-site': site } },
      403,
      'forbidden',
    );
  }
});

test('accepts the app’s own page', async () => {
  for (const origin of ['http://localhost:4320', 'http://127.0.0.1:4320']) {
    const headers = { ...asApp, origin, 'sec-fetch-site': 'same-origin' };
    await expectStatus({ ...settings, headers }, 200);
  }
  await expectStatus(
    { method: 'GET', url: '/api/health', headers: { 'sec-fetch-site': 'none' } },
    200,
  );
});

test('accepts Vite’s page only when DUET_DEV_ORIGIN names it, and never in production', async () => {
  const origin = 'http://127.0.0.1:5173';
  const dev = await buildServer(loadConfig({ DUET_DATA: folder, DUET_DEV_ORIGIN: origin }), db, {
    tokens,
  });
  const fromVite = { ...settings, headers: { host: 'localhost:4320', ...asApp, origin } };
  expect((await dev.inject(fromVite)).statusCode).toBe(200);
  await dev.close();

  const env = {
    DUET_DATA: folder,
    DUET_DEV_ORIGIN: origin,
    NODE_ENV: 'production',
  };
  expect(loadConfig(env).devOrigin).toBeNull();
  for (const remote of ['https://evil.example', 'http://evil.example:5173', 'http://127.0.0.1']) {
    expect(() => loadConfig({ DUET_DEV_ORIGIN: remote })).toThrow(/DUET_DEV_ORIGIN/);
  }
});

test('requires JSON for writes that carry a body', async () => {
  const asText = {
    ...addTask,
    payload: '{"title":"x"}',
    headers: { ...asApp, 'content-type': 'text/plain' },
  };
  await expectStatus(asText, 415, 'not_json');
  const asForm = {
    ...addTask,
    payload: 'title=x',
    headers: { ...asApp, 'content-type': 'application/x-www-form-urlencoded' },
  };
  await expectStatus(asForm, 415, 'not_json');
  // A write with no body gets past the guard: here, to running a schedule that doesn't exist.
  await expectStatus(
    { method: 'POST', url: '/api/schedules/1/runs', headers: asApp },
    404,
    'not_found',
  );
});

test('only the app can approve, delete or change settings', async () => {
  const requests = [
    [settings, 200],
    // Past the guard, approving one that doesn't exist, and deleting a task that doesn't.
    [approve, 404],
    [{ method: 'DELETE', url: '/api/tasks/1' } as const, 404],
  ] as const;
  for (const [request, allowed] of requests) {
    await expectStatus(request, 403, 'forbidden');
    await expectStatus({ ...request, headers: asRun }, 403, 'forbidden');
    await expectStatus(
      { ...request, headers: { 'x-duet-token': 'f'.repeat(tokens.app.length) } },
      403,
      'forbidden',
    );
    await expectStatus(
      { ...request, headers: { authorization: `Bearer ${tokens.app}` } },
      403,
      'forbidden',
    );
    await expectStatus({ ...request, headers: asApp }, allowed);
  }
});

test('a run can make the calls its prompts describe, while it lasts', async () => {
  await expectStatus(addTask, 403, 'forbidden');
  await expectStatus({ ...addTask, headers: asRun }, 201);
  await expectStatus({ ...addTask, headers: asApp }, 201);
  await expectStatus(
    { ...addTask, headers: { authorization: `Bearer ${endedRunToken}` } },
    403,
    'forbidden',
  );
  await expectStatus({ ...addTask, headers: { 'x-duet-token': runToken } }, 403, 'forbidden');
});

test('only a run’s hook checks its tool calls', async () => {
  await expectStatus(checkTool, 403, 'forbidden');
  await expectStatus({ ...checkTool, headers: asApp }, 403, 'forbidden');
  await expectStatus({ ...checkTool, headers: asRun }, 200);
});

test('anyone may read', async () => {
  await expectStatus({ method: 'GET', url: '/api/tasks' }, 200);
  await expectStatus({ method: 'GET', url: '/api/app' }, 200);
});

test('who is calling comes from the token, never the body', async () => {
  const bare = Fastify();
  registerErrorHandlers(bare);
  registerGuard(bare, { port: 4320, devOrigin: null, tokens });
  bare.post('/whoami', (request) => request.caller);
  const ask = (headers: Record<string, string>) =>
    bare.inject({
      method: 'POST',
      url: '/whoami',
      headers: { host: 'localhost:4320', ...headers },
      payload: { caller: { kind: 'app' }, author: 'sam', runId: 1 },
    });
  expect((await ask({})).json()).toEqual({ kind: 'anyone' });
  expect((await ask(asRun)).json()).toEqual({ kind: 'run', runId: 7 });
  expect((await ask(asApp)).json()).toEqual({ kind: 'app' });
  await bare.close();
});

test('every operation in the spec says who may call it', () => {
  const spec = readSpec();
  expect(() => callerRulesOf(spec)).not.toThrow();
  const broken = structuredClone(spec);
  const health = broken.paths['/api/health'] as { get: Record<string, unknown> };
  delete health.get['x-duet-caller'];
  expect(() => callerRulesOf(broken)).toThrow(/getHealth needs an x-duet-caller/);
  health.get['x-duet-caller'] = 'admin';
  expect(() => callerRulesOf(broken)).toThrow(/not admin/);
});

test('tokens are new each start, and a run’s stops working when it ends', () => {
  const other = new Tokens();
  expect(other.app).not.toBe(tokens.app);
  expect(other.isApp(tokens.app)).toBe(false);
  expect(other.isApp('')).toBe(false);
  const first = other.startRun(1);
  const second = other.startRun(2);
  expect(first).not.toBe(second);
  expect(other.runOf(first)).toBe(1);
  other.endRun(1);
  expect(other.runOf(first)).toBeUndefined();
  expect(other.runOf(second)).toBe(2);
  expect(other.runOf(other.app)).toBeUndefined();
});
