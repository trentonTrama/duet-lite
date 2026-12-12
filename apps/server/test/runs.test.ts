// The runs API: reading runs and their logs, and stopping one. Starting runs is each kind's own (see runner.ts).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import { zRun, zRunLog } from '@duet-lite/contract/zod';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db, agentId, task, folder } = await runnerDatabase();
const tokens = new Tokens();
const events = new RecordingEvents();
const cli = scriptedCli();
const runner = new Runner({ config, db, events, tokens, cli });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());

const call = (options: InjectOptions) =>
  app.inject({ ...options, headers: { host: 'localhost:4320', ...options.headers } });
const asApp = { 'x-duet-token': tokens.app };

const venue = await task('Book the offsite venue');
const done = await db.run.create({
  data: { agentId, kind: 'plan', taskId: venue.id, status: 'done', logPath: 'runs/log-test.log' },
});
const waiting = await db.run.create({ data: { agentId, kind: 'reply', taskId: venue.id } });

test('reads a run, as the spec has it', async () => {
  const response = await call({ url: `/api/runs/${done.id}` });
  expect(response.statusCode).toBe(200);
  expect(zRun.parse(response.json())).toMatchObject({
    id: done.id,
    status: 'done',
    taskId: venue.id,
  });
  expect((await call({ url: '/api/runs/9999' })).statusCode).toBe(404);
});

test('lists runs newest first, by status, and under their task', async () => {
  const all = (await call({ url: '/api/runs' })).json<{ id: number }[]>();
  expect(all.map((run) => run.id)).toEqual([waiting.id, done.id]);
  const finished = (await call({ url: '/api/runs?status=done' })).json<{ id: number }[]>();
  expect(finished.map((run) => run.id)).toEqual([done.id]);
  const ofTask = (await call({ url: `/api/tasks/${venue.id}/runs` })).json<{ id: number }[]>();
  expect(ofTask).toHaveLength(2);
  for (const parent of ['tasks', 'meetings', 'conversations', 'schedules']) {
    expect((await call({ url: `/api/${parent}/9999/runs` })).statusCode, parent).toBe(404);
  }
});

test('reads the end of a run’s log, cut at a line when it’s long', async () => {
  mkdirSync(path.join(folder, 'runs'), { recursive: true });
  writeFileSync(path.join(folder, 'runs', 'log-test.log'), '{"type":"system"}\n');
  expect(zRunLog.parse((await call({ url: `/api/runs/${done.id}/log` })).json())).toEqual({
    text: '{"type":"system"}\n',
    isTruncated: false,
  });
  const line = `${JSON.stringify({ type: 'assistant', text: 'x'.repeat(1000) })}\n`;
  writeFileSync(path.join(folder, 'runs', 'log-test.log'), line.repeat(1100));
  const long = zRunLog.parse((await call({ url: `/api/runs/${done.id}/log` })).json());
  expect(long.isTruncated).toBe(true);
  expect(long.text.startsWith('{"type":"assistant"')).toBe(true);
  expect(long.text.length).toBeLessThanOrEqual(1024 * 1024);
  // Not started yet: nothing to read.
  expect((await call({ url: `/api/runs/${waiting.id}/log` })).json()).toEqual({
    text: '',
    isTruncated: false,
  });
});

test('only the app stops a run; stopping an ended one is a conflict', async () => {
  const stop = (id: number, headers = {}) =>
    call({ method: 'PATCH', url: `/api/runs/${id}`, payload: { status: 'stopped' }, headers });
  expect((await stop(waiting.id)).statusCode).toBe(403);
  const stopped = await stop(waiting.id, asApp);
  expect(stopped.statusCode).toBe(200);
  expect(zRun.parse(stopped.json())).toMatchObject({ id: waiting.id, status: 'stopped' });
  expect(
    events.sent.some(
      (event) =>
        event.type === 'run' && event.run.id === waiting.id && event.run.status === 'stopped',
    ),
  ).toBe(true);
  expect((await stop(done.id, asApp)).statusCode).toBe(409);
  expect((await stop(9999, asApp)).statusCode).toBe(404);
  expect(cli.runs).toHaveLength(0);
});
