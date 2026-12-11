import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { zAppInfo, zError, zHealth } from '@duet-lite/contract/zod';
import { loadConfig } from '../src/config.ts';
import { ApiError, registerErrorHandlers } from '../src/http/errors.ts';
import { buildServer } from '../src/http/server.ts';
import { readSpec } from '../src/http/spec.ts';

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
const app = await buildServer(config);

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
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  expect(response.statusCode).toBe(200);
  expect(zHealth.parse(response.json())).toEqual({ status: 'ok', version: '0.0.0' });
});

test('says how it is set up', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/app' });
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
  const response = await other.inject({ method: 'GET', url: '/api/app' });
  expect(zAppInfo.parse(response.json()).isClaudeFound).toBe(false);
  await other.close();
});

interface Parameter {
  in?: string;
  required?: boolean;
  name?: string;
  example?: unknown;
}
type Operations = Record<string, { operationId: string; parameters?: Parameter[] }>;

test('answers 501 for every operation not built yet', async () => {
  const built = new Set(['getHealth', 'getAppInfo']);
  const paths = readSpec().paths as Record<string, Operations>;
  const reads = Object.entries(paths).flatMap(([url, methods]) =>
    Object.entries(methods)
      .filter(
        ([method, { operationId }]) =>
          ['get', 'delete'].includes(method) && !built.has(operationId),
      )
      .map(([method, { parameters = [] }]) => ({
        method: method.toUpperCase() as 'GET' | 'DELETE',
        url: url.replace(/\{[^}]+\}/g, '1'),
        // Required query parameters are checked before the handler runs, so send their examples.
        query: Object.fromEntries<string>(
          parameters
            .filter((p) => p.in === 'query' && p.required)
            .map((p): [string, string] => [p.name ?? '', String(p.example)]),
        ),
      })),
  );
  expect(reads.length).toBeGreaterThan(50);
  for (const request of reads) {
    expectError(await app.inject(request), 501, 'not_built');
  }
  // And a write with a valid body.
  expectError(
    await app.inject({ method: 'PATCH', url: '/api/settings', payload: { aboutMe: '' } }),
    501,
    'not_built',
  );
});

test('checks requests against the spec', async () => {
  const badId = await app.inject({ method: 'GET', url: '/api/tasks/abc' });
  expectError(badId, 400, 'bad_request');
  expect(zError.parse(badId.json()).error.message).toMatch(/taskId/);

  const badBody = {
    method: 'PATCH',
    url: '/api/settings',
    payload: { calendarSyncMinutes: -1 },
  } as const;
  expectError(await app.inject(badBody), 400, 'bad_request');
});

test('answers bad requests in the spec’s error shape', async () => {
  expectError(await app.inject({ method: 'GET', url: '/nothing-here' }), 404, 'not_found');
  const json = { 'content-type': 'application/json' };
  expectError(
    await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: json,
      payload: '{"aboutMe": ',
    }),
    400,
    'bad_request',
  );
  expectError(
    await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: { 'content-type': 'application/xml' },
      payload: '<a/>',
    }),
    415,
    'not_json',
  );
  const huge = JSON.stringify({ aboutMe: 'x'.repeat(9 * 1024 * 1024) });
  expectError(
    await app.inject({ method: 'PATCH', url: '/api/settings', headers: json, payload: huge }),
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
