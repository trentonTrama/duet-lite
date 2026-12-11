import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance, type InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { zAppInfo, zError, zHealth } from '@duet-lite/contract/zod';
import { loadConfig } from '../src/config.ts';
import { ApiError, registerErrorHandlers } from '../src/http/errors.ts';
import { buildServer } from '../src/http/server.ts';
import { callerRulesOf, operationsOf, readSpec } from '../src/http/spec.ts';
import { Tokens } from '../src/http/tokens.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'duet-server-'));
const claude = path.join(folder, 'claude');
writeFileSync(claude, '#!/bin/sh\n');
chmodSync(claude, 0o755);
const config = loadConfig({
  DUET_DATA: folder,
  DUET_USER: 'sam',
  DUET_CWD: '/work',
  DUET_CLAUDE_BIN: claude,
});
const tokens = new Tokens();
const runToken = tokens.startRun(7);
const app = await buildServer(config, { tokens });

type As = 'app' | 'run' | 'anyone';
const credentials = (as: As): Record<string, string> =>
  as === 'app'
    ? { 'x-duet-token': tokens.app }
    : as === 'run'
      ? { authorization: `Bearer ${runToken}` }
      : {};

/** A request from the app on this computer, unless `as` says otherwise. */
function call(options: InjectOptions & { as?: As }, server: FastifyInstance = app) {
  const { as = 'app', headers, ...rest } = options;
  return server.inject({
    ...rest,
    headers: { host: 'localhost:4320', ...credentials(as), ...headers },
  });
}

beforeAll(() => app.ready());
afterAll(() => app.close());

function expectError(
  response: { statusCode: number; json: () => unknown },
  status: number,
  code: string,
) {
  expect(response.statusCode).toBe(status);
  expect(zError.parse(response.json()).error.code).toBe(code);
}

test('says it is up', async () => {
  const response = await call({ method: 'GET', url: '/api/health' });
  expect(response.statusCode).toBe(200);
  expect(zHealth.parse(response.json())).toEqual({ status: 'ok', version: '0.0.0' });
});

test('says how it is set up', async () => {
  const response = await call({ method: 'GET', url: '/api/app' });
  expect(response.statusCode).toBe(200);
  expect(zAppInfo.parse(response.json())).toEqual({
    userName: 'sam',
    dataFolder: folder,
    defaultCwd: '/work',
    permissionMode: 'auto',
    isClaudeFound: true,
  });
});

test("says when the claude CLI isn't installed", async () => {
  const other = await buildServer({ ...config, claudeBin: 'no-such-claude', searchPath: folder });
  const response = await call({ method: 'GET', url: '/api/app' }, other);
  expect(zAppInfo.parse(response.json()).isClaudeFound).toBe(false);
  await other.close();
});

interface Parameter {
  in?: string;
  required?: boolean;
  name?: string;
  example?: unknown;
}
interface Operation {
  operationId: string;
  parameters?: Parameter[];
  requestBody?: { content: Record<string, { example?: unknown }> };
}
type Operations = Record<string, Operation>;

test('answers 501 for every operation not built yet', async () => {
  const built = new Set(['getHealth', 'getAppInfo']);
  const paths = readSpec().paths as Record<string, Operations>;
  const requests = Object.entries(paths).flatMap(([url, methods]) =>
    Object.entries(methods)
      .filter(([, { operationId }]) => !built.has(operationId))
      .map(([method, { operationId, parameters = [], requestBody }]) => ({
        operationId,
        method: method.toUpperCase() as 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
        url: url.replace(/\{[^}]+\}/g, '1'),
        // Requests are checked before the handler runs, so send the spec's examples.
        query: Object.fromEntries<string>(
          parameters
            .filter((p) => p.in === 'query' && p.required)
            .map((p): [string, string] => [p.name ?? '', String(p.example)]),
        ),
        ...(requestBody
          ? { payload: requestBody.content['application/json']?.example as object }
          : {}),
      })),
  );
  expect(requests.length).toBe(operationsOf(readSpec()).length - built.size);
  const rules = callerRulesOf(readSpec());
  const asFor = { any: 'anyone', ui: 'app', run: 'run', hook: 'run' } as const;
  for (const request of requests) {
    const response = await call({ ...request, as: asFor[rules.get(request.operationId) ?? 'ui'] });
    expect(response.statusCode, `${request.method} ${request.url}: ${response.body}`).toBe(501);
    expect(zError.parse(response.json()).error.code).toBe('not_built');
  }
});

test('checks requests against the spec', async () => {
  const badId = await call({ method: 'GET', url: '/api/tasks/abc' });
  expectError(badId, 400, 'bad_request');
  expect(zError.parse(badId.json()).error.message).toMatch(/taskId/);

  const badBody = {
    method: 'PATCH',
    url: '/api/settings',
    payload: { calendarSyncMinutes: -1 },
  } as const;
  expectError(await call(badBody), 400, 'bad_request');
});

test('answers bad requests in the spec’s error shape', async () => {
  expectError(await call({ method: 'GET', url: '/nothing-here' }), 404, 'not_found');
  const json = { 'content-type': 'application/json' };
  expectError(
    await call({
      method: 'PATCH',
      url: '/api/settings',
      headers: json,
      payload: '{"aboutMe": ',
    }),
    400,
    'bad_request',
  );
  expectError(
    await call({
      method: 'PATCH',
      url: '/api/settings',
      headers: { 'content-type': 'application/xml' },
      payload: '<a/>',
    }),
    415,
    'not_json',
  );
  // Fastify reads text/plain by default, and another website's form can send it without asking first.
  const asText = {
    method: 'POST',
    url: '/api/tasks',
    headers: { 'content-type': 'text/plain' },
    payload: 'x',
  } as const;
  expectError(await call(asText), 415, 'not_json');
  expectError(await call({ method: 'GET', url: '/api/%zz' }), 400, 'bad_request');
  const huge = JSON.stringify({ aboutMe: 'x'.repeat(9 * 1024 * 1024) });
  expectError(
    await call({ method: 'PATCH', url: '/api/settings', headers: json, payload: huge }),
    413,
    'too_large',
  );
});

test('hides what went wrong inside the server', async () => {
  const bare = Fastify();
  registerErrorHandlers(bare);
  bare.get('/bug', () => {
    throw new Error('secret path /Users/sam/private');
  });
  bare.get('/refused', () => {
    throw new ApiError(409, 'conflict', 'That changed.', { id: 1 });
  });

  const bug = await bare.inject({ method: 'GET', url: '/bug' });
  expectError(bug, 500, 'internal');
  expect(bug.body).not.toContain('secret');

  const refused = await bare.inject({ method: 'GET', url: '/refused' });
  expectError(refused, 409, 'conflict');
  expect(refused.json()).toEqual({
    error: { code: 'conflict', message: 'That changed.', details: { id: 1 } },
  });
});
