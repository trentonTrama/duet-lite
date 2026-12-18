// What the AI cost: every run and quick call since a time, by area, model and day, and what picking up sessions cost.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { RunResume } from '@duet-lite/contract/types';
import { zSpend } from '@duet-lite/contract/zod';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { updateRunIf } from '../src/modules/runs/runs.repository.ts';
import { recordQuickCall } from '../src/modules/spend/quick-calls.ts';
import { Runner } from '../src/runner/runner.ts';
import { StreamReader } from '../src/runner/stream.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db, agentId, task } = await runnerDatabase();
const tokens = new Tokens();
const events = new RecordingEvents();
const runner = new Runner({ config, db, events, tokens, cli: scriptedCli() });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());

const call = (options: InjectOptions) =>
  app.inject({ ...options, headers: { host: 'localhost:4320', ...options.headers } });

const SONNET = 'claude-sonnet-5-5';
const usage = (costUsd: number, model = SONNET) => [
  {
    model,
    inputTokens: 10,
    outputTokens: 100,
    cacheReadTokens: 1000,
    cacheWriteTokens: 0,
    costUsd,
  },
];

const venue = await task('Book the offsite venue');
const meeting = await db.meeting.create({
  data: { title: 'Offsite planning', startsAt: new Date('2026-12-10T15:00:00Z') },
});
const schedule = await db.schedule.create({
  data: {
    title: 'Weekly digest',
    instructions: 'Sum up the week.',
    cron: '0 9 * * 1',
    cwd: '/work',
  },
});
// Saved the way the runner saves a run that ends, which keeps its spend apart from it too.
const run = async ({
  costUsd,
  resume,
  ...data
}: { kind: string; startedAt: Date; costUsd: number; resume?: RunResume } & Record<
  string,
  unknown
>) => {
  const { id } = await db.run.create({ data: { agentId, status: 'running', ...data } });
  await updateRunIf(db, id, ['running'], {
    status: 'done',
    usage: usage(costUsd),
    costUsd,
    resume: resume ?? null,
  });
};

await run({
  kind: 'plan',
  taskId: venue.id,
  startedAt: new Date('2026-12-01T10:00:00'),
  costUsd: 1,
});
await run({
  kind: 'reply',
  taskId: venue.id,
  startedAt: new Date('2026-12-09T10:00:00'),
  costUsd: 0.25,
  resume: { tokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 1000, isCold: true, costUsd: 0.1 },
});
await run({
  kind: 'summary',
  meetingId: meeting.id,
  startedAt: new Date('2026-12-10T10:00:00'),
  costUsd: 0.5,
});
await run({
  kind: 'schedule',
  scheduleId: schedule.id,
  taskId: venue.id,
  startedAt: new Date('2026-12-10T11:00:00'),
  costUsd: 0.05,
});
await run({ kind: 'calendar-sync', startedAt: new Date('2026-12-10T12:00:00'), costUsd: 0.02 });
// Stopped before it started: nothing spent, and not counted.
await db.run.create({ data: { agentId, kind: 'plan', taskId: venue.id, status: 'stopped' } });

test('a quick call keeps what it used, from what the CLI said', async () => {
  const reader = new StreamReader();
  reader.read(
    JSON.stringify({
      type: 'assistant',
      message: {
        id: 'm1',
        model: 'claude-haiku-5-5',
        usage: { input_tokens: 40, output_tokens: 8 },
      },
    }),
  );
  reader.read(
    JSON.stringify({
      type: 'result',
      result: 'Book the offsite venue',
      total_cost_usd: 0.001,
      modelUsage: { 'claude-haiku-5-5': { inputTokens: 40, outputTokens: 8, costUSD: 0.001 } },
    }),
  );
  await recordQuickCall(db, 'task-title', reader.finish({ code: 0, error: null }, ''));
  const kept = await db.aiCall.findMany({ where: { runId: null } });
  expect(kept).toHaveLength(1);
  expect(kept[0]).toMatchObject({ kind: 'task-title', area: 'naming', costUsd: 0.001 });
});

test('sums every run and quick call, by area, model and day, with what resumes cost', async () => {
  const response = await call({ url: '/api/spend' });
  expect(response.statusCode).toBe(200);
  const spend = zSpend.parse(response.json());
  expect(spend.since).toBeNull();
  expect(spend.costUsd).toBeCloseTo(1.821, 6);
  expect(spend.callCount).toBe(6);
  expect(spend.resumes).toEqual({ count: 1, coldCount: 1, tokens: 1000, costUsd: 0.1 });
  expect(spend.byArea).toEqual([
    { area: 'tasks', costUsd: 1.25, callCount: 2 },
    { area: 'meetings', costUsd: 0.5, callCount: 1 },
    { area: 'schedules', costUsd: 0.05, callCount: 1 },
    { area: 'calendar', costUsd: 0.02, callCount: 1 },
    { area: 'naming', costUsd: 0.001, callCount: 1 },
  ]);
  expect(spend.byModel.map((model) => model.model)).toEqual([SONNET, 'claude-haiku-5-5']);
  expect(spend.byModel[0]).toMatchObject({ outputTokens: 500, costUsd: 1.82 });
  expect(spend.byDay.slice(0, 3)).toEqual([
    { day: '2026-12-01', costUsd: 1 },
    { day: '2026-12-09', costUsd: 0.25 },
    { day: '2026-12-10', costUsd: 0.57 },
  ]);
});

test('counts only what started since a time', async () => {
  const response = await call({ url: '/api/spend?since=2026-12-09T00:00:00Z' });
  const spend = zSpend.parse(response.json());
  expect(spend.since).toBe('2026-12-09T00:00:00.000Z');
  expect(spend.byArea.find((area) => area.area === 'tasks')).toEqual({
    area: 'tasks',
    costUsd: 0.25,
    callCount: 1,
  });
  expect((await call({ url: '/api/spend?since=last-week' })).statusCode).toBe(400);
});

test('what was spent stays counted after what it was for is deleted', async () => {
  // The meeting's runs go with it.
  await db.meeting.delete({ where: { id: meeting.id } });
  expect(await db.run.count({ where: { kind: 'summary' } })).toBe(0);
  const spend = zSpend.parse((await call({ url: '/api/spend' })).json());
  expect(spend.costUsd).toBeCloseTo(1.821, 6);
  expect(spend.byArea).toContainEqual({ area: 'meetings', costUsd: 0.5, callCount: 1 });
});
