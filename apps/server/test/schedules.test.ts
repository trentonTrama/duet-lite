// Schedules through the API, and the scheduler starting their runs through a fake runner.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zCronPreview, zSchedule } from '@duet-lite/contract/zod';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Scheduler, type ScheduleRun } from '../src/modules/schedules/scheduler.ts';
import { testDatabase } from './database.ts';

const work = mkdtempSync(path.join(tmpdir(), 'duet-schedules-'));
const { config, db } = await testDatabase({ DUET_CWD: work });
const tokens = new Tokens();
const runToken = tokens.startRun(7);
const sent: ServerEvent[] = [];
const events = new Events();
events['send'] = (event: ServerEvent) => sent.push(event);
const app = await buildServer(config, db, { tokens, events });
beforeAll(() => app.ready());
afterAll(() => app.close());

type As = 'app' | 'run' | 'anyone';
function call(options: InjectOptions & { as?: As }) {
  const { as = 'app', headers, ...rest } = options;
  const credentials =
    as === 'app'
      ? { 'x-duet-token': tokens.app }
      : as === 'run'
        ? { authorization: `Bearer ${runToken}` }
        : {};
  return app.inject({ ...rest, headers: { host: 'localhost:4320', ...credentials, ...headers } });
}
const add = (payload: object, as: As = 'app') =>
  call({ method: 'POST', url: '/api/schedules', payload, as });
const friday = { title: 'Friday review', cron: '0 16 * * 5', instructions: 'What did I finish?' };

test('adds a schedule, working in the default folder, with its next run', async () => {
  const response = await add(friday);
  expect(response.statusCode).toBe(201);
  const schedule = zSchedule.parse(response.json());
  expect(schedule).toMatchObject({
    ...friday,
    cwd: work,
    isEnabled: true,
    conversationId: null,
    cronDescription: 'Every Friday at 4:00 PM',
    cronError: null,
    lastRunAt: null,
  });
  const nextRun = new Date(schedule.nextRunAt ?? '');
  expect(nextRun.getDay()).toBe(5);
  expect(nextRun.getHours()).toBe(16);
  expect(nextRun.getTime()).toBeGreaterThan(Date.now());
  expect(sent.at(-1)).toMatchObject({ change: 'created', resource: 'schedule', id: schedule.id });
});

test('refuses a cron that makes no sense or never fires, blanks, and missing things', async () => {
  expect((await add({ ...friday, cron: '0 16 * *' })).json()).toMatchObject({
    error: { code: 'bad_request', message: expect.stringMatching(/five fields/) as string },
  });
  expect((await add({ ...friday, cron: '0 9 30 2 *' })).statusCode).toBe(400);
  expect((await add({ ...friday, title: ' ' })).statusCode).toBe(400);
  expect((await add({ ...friday, instructions: ' ' })).statusCode).toBe(400);
  expect((await add({ ...friday, conversationId: 9999 })).statusCode).toBe(400);
  expect((await add({ ...friday, cwd: path.join(work, 'gone') })).statusCode).toBe(400);
  expect((await add(friday, 'run')).statusCode).toBe(403);
});

test('turning it off clears the next run; changing the timing counts from now', async () => {
  const schedule = zSchedule.parse((await add({ ...friday, isEnabled: false })).json());
  expect(schedule.nextRunAt).toBeNull();
  const url = `/api/schedules/${schedule.id}`;
  const on = zSchedule.parse(
    (await call({ method: 'PATCH', url, payload: { isEnabled: true } })).json(),
  );
  expect(on.nextRunAt).not.toBeNull();
  const retimed = zSchedule.parse(
    (await call({ method: 'PATCH', url, payload: { cron: '0  9 * * 1' } })).json(),
  );
  expect(retimed).toMatchObject({ cron: '0 9 * * 1', cronDescription: 'Every Monday at 9:00 AM' });
  expect(new Date(retimed.nextRunAt ?? '').getDay()).toBe(1);
  // A change that isn't about timing leaves the next run alone.
  const renamed = zSchedule.parse(
    (await call({ method: 'PATCH', url, payload: { title: 'Monday review' } })).json(),
  );
  expect(renamed.nextRunAt).toBe(retimed.nextRunAt);
  const off = zSchedule.parse(
    (await call({ method: 'PATCH', url, payload: { isEnabled: false } })).json(),
  );
  expect(off.nextRunAt).toBeNull();
  expect(sent.at(-1)).toMatchObject({ change: 'updated', resource: 'schedule', id: schedule.id });
  expect((await call({ method: 'PATCH', url, payload: { cron: 'nope' } })).statusCode).toBe(400);
  expect(
    (await call({ method: 'PATCH', url, payload: { title: 'x' }, as: 'run' })).statusCode,
  ).toBe(403);
});

test('deleting a schedule keeps the tasks it made', async () => {
  const schedule = zSchedule.parse((await add(friday)).json());
  const task = await db.task.create({ data: { title: 't', cwd: work, scheduleId: schedule.id } });
  const url = `/api/schedules/${schedule.id}`;
  expect((await call({ method: 'DELETE', url, as: 'anyone' })).statusCode).toBe(403);
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(204);
  expect(sent.at(-1)).toMatchObject({ change: 'deleted', resource: 'schedule', id: schedule.id });
  expect(await db.task.findUnique({ where: { id: task.id } })).toMatchObject({ scheduleId: null });
  expect((await call({ url })).statusCode).toBe(404);
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(404);
});

test('a stored cron that can’t run says why, and has no next run', async () => {
  const row = await db.schedule.create({
    data: { title: 'Old', cron: '0 9 * *', cwd: work, nextRunAt: new Date() },
  });
  const schedule = zSchedule.parse((await call({ url: `/api/schedules/${row.id}` })).json());
  expect(schedule.cronError).toMatch(/five fields/);
  expect(schedule.nextRunAt).toBeNull();
  const listed = zSchedule.array().parse((await call({ url: '/api/schedules' })).json());
  expect(listed.find((s) => s.id === row.id)?.cronError).toMatch(/five fields/);
});

test('previews an expression; one that makes no sense is still a 200', async () => {
  const preview = async (expression: string) => {
    const response = await call({
      url: `/api/cron-preview?expression=${encodeURIComponent(expression)}`,
      as: 'anyone',
    });
    expect(response.statusCode).toBe(200);
    return zCronPreview.parse(response.json());
  };
  const good = await preview('0 9 * * 1');
  expect(good).toMatchObject({
    isValid: true,
    description: 'Every Monday at 9:00 AM',
    error: null,
  });
  expect(good.nextRuns).toHaveLength(3);
  expect(await preview('0 9 * *')).toMatchObject({
    isValid: false,
    description: null,
    nextRuns: [],
  });
});

// The scheduler, on a clock the test controls, with a fake runner that only records what it was asked.
const started: ScheduleRun[] = [];
const fakeRunner = {
  add: (run: ScheduleRun) => {
    started.push(run);
    return Promise.resolve({ id: started.length });
  },
};
let clock = new Date(2026, 11, 11, 10, 0);
const logged: string[] = [];
const scheduler = new Scheduler(db, events, fakeRunner, {
  now: () => clock,
  log: (message) => logged.push(message),
});
const claude = await db.agent.create({
  data: { handle: 'claude', name: 'Claude', isBuiltIn: true },
});

beforeEach(async () => {
  await db.schedule.deleteMany();
  started.length = 0;
  clock = new Date(2026, 11, 11, 10, 0);
});

test('starts a schedule’s run when it’s due, once, and plans the next', async () => {
  const schedule = await db.schedule.create({
    data: {
      title: 'Daily',
      cron: '30 10 * * *',
      cwd: work,
      nextRunAt: new Date(2026, 11, 11, 10, 30),
    },
  });
  await scheduler.tick();
  expect(started).toEqual([]);

  clock = new Date(2026, 11, 11, 10, 30, 10);
  await Promise.all([scheduler.tick(), scheduler.tick()]);
  await scheduler.tick();
  expect(started).toEqual([
    {
      agentId: claude.id,
      kind: 'schedule',
      scheduleId: schedule.id,
      conversationId: null,
      trigger: 'schedule',
    },
  ]);
  expect(await db.schedule.findUnique({ where: { id: schedule.id } })).toMatchObject({
    lastRunAt: clock,
    nextRunAt: new Date(2026, 11, 12, 10, 30),
  });
  expect(sent.at(-1)).toMatchObject({ change: 'updated', resource: 'schedule', id: schedule.id });
});

test('times missed while duet-lite was closed get one catch-up run, not one each', async () => {
  const conversation = await db.conversation.create({ data: {} });
  const schedule = await db.schedule.create({
    data: {
      title: 'Hourly',
      cron: '0 * * * *',
      cwd: work,
      conversationId: conversation.id,
      nextRunAt: new Date(2026, 11, 8, 9, 0),
    },
  });
  await scheduler.tick();
  await scheduler.tick();
  expect(started).toEqual([
    expect.objectContaining({
      scheduleId: schedule.id,
      conversationId: conversation.id,
      trigger: 'catch-up',
    }),
  ]);
  expect((await db.schedule.findUnique({ where: { id: schedule.id } }))?.nextRunAt).toEqual(
    new Date(2026, 11, 11, 11, 0),
  );
});

test('leaves alone what is off or can’t run, and plans one that has no next run', async () => {
  const past = new Date(2026, 11, 1);
  await db.schedule.create({
    data: { title: 'Off', cron: '0 * * * *', cwd: work, isEnabled: false, nextRunAt: past },
  });
  await db.schedule.create({
    data: { title: 'Broken', cron: '0 9 * *', cwd: work, nextRunAt: past },
  });
  const unplanned = await db.schedule.create({
    data: { title: 'New', cron: '0 * * * *', cwd: work },
  });
  await scheduler.tick();
  expect(started).toEqual([]);
  expect((await db.schedule.findUnique({ where: { id: unplanned.id } }))?.nextRunAt).toEqual(
    new Date(2026, 11, 11, 11, 0),
  );
});

test('a run that can’t start is logged, and doesn’t stop the others', async () => {
  const failing = { add: () => Promise.reject(new Error('the runner is down')) };
  const quiet = new Scheduler(db, events, failing, {
    now: () => clock,
    log: (m) => logged.push(m),
  });
  await db.schedule.create({
    data: { title: 'A', cron: '0 * * * *', cwd: work, nextRunAt: new Date(2026, 11, 11, 9, 59) },
  });
  await db.schedule.create({
    data: { title: 'B', cron: '0 * * * *', cwd: work, nextRunAt: new Date(2026, 11, 11, 9, 59) },
  });
  await quiet.tick();
  expect(logged.filter((message) => message.includes('the runner is down'))).toHaveLength(2);
});

test('starts and stops on its own timer', async () => {
  const timed = new Scheduler(db, events, fakeRunner, { tickMs: 10, now: () => clock });
  await db.schedule.create({
    data: { title: 'Due', cron: '0 * * * *', cwd: work, nextRunAt: new Date(2026, 11, 11, 9, 59) },
  });
  timed.start();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await timed.stop();
  expect(started).toHaveLength(1);
});

test('with no agent, a due schedule waits, says so once, and runs when there is one', async () => {
  await db.agent.update({ where: { id: claude.id }, data: { isBuiltIn: false } });
  const due = new Date(2026, 11, 11, 9, 59);
  const schedule = await db.schedule.create({
    data: { title: 'Waits', cron: '0 * * * *', cwd: work, nextRunAt: due },
  });
  logged.length = 0;
  try {
    await scheduler.tick();
    await scheduler.tick();
    expect(started).toEqual([]);
    expect(logged).toHaveLength(1);
    expect(await db.schedule.findUnique({ where: { id: schedule.id } })).toMatchObject({
      nextRunAt: due,
      lastRunAt: null,
    });
  } finally {
    await db.agent.update({ where: { id: claude.id }, data: { isBuiltIn: true } });
  }
  await scheduler.tick();
  expect(started).toHaveLength(1);
});

test('a run that can’t be added leaves “last ran” alone', async () => {
  const failing = { add: () => Promise.reject(new Error('no')) };
  const quiet = new Scheduler(db, events, failing, { now: () => clock, log: () => undefined });
  const schedule = await db.schedule.create({
    data: {
      title: 'Fails',
      cron: '0 * * * *',
      cwd: work,
      nextRunAt: new Date(2026, 11, 11, 9, 59),
    },
  });
  await quiet.tick();
  expect((await db.schedule.findUnique({ where: { id: schedule.id } }))?.lastRunAt).toBeNull();
});

test('keeps instructions as written', async () => {
  const instructions = '    npm test\n\nThen tell me what failed.';
  expect((await add({ ...friday, instructions })).json()).toMatchObject({ instructions });
});
