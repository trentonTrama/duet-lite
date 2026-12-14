// A calendar sync reads the calendar through a `calendar-sync` run, with the drafts-only layers every run has. With
// a scripted CLI: never a real, billed run, and never a real calendar.
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import { zCalendarSync, zMeeting, zRun } from '@duet-lite/contract/zod';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { eventually, RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db } = await runnerDatabase();
const tokens = new Tokens();
const events = new RecordingEvents();
const cli = scriptedCli();
const runner = new Runner({ config, db, events, tokens, cli });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());

const project = await db.project.create({
  data: { key: 'BUD', title: 'Budget 2027', brief: 'Keep spending flat.\nMore after.' },
});
await db.project.create({ data: { key: 'OLD', title: 'Done already', status: 'done' } });
const WEEK = { from: '2027-02-01T00:00:00.000Z', to: '2027-02-08T00:00:00.000Z' };

async function call(options: InjectOptions) {
  const headers = { host: 'localhost:4320', 'x-duet-token': tokens.app };
  return app.inject({ ...options, headers });
}
const getSync = async (id: number) =>
  zCalendarSync.parse((await call({ url: `/api/calendar-syncs/${String(id)}` })).json());
const getRun = async (id: number) =>
  zRun.parse((await call({ url: `/api/runs/${String(id)}` })).json());

/** Starts a sync and waits for its run to start. */
async function startSync() {
  const response = await call({ method: 'POST', url: '/api/calendar-syncs', payload: WEEK });
  expect(response.statusCode, response.body).toBe(201);
  const { id } = zCalendarSync.parse(response.json());
  await cli.started(cli.runs.length + 1);
  const scripted = cli.runs.at(-1);
  if (!scripted) throw new Error('No run started');
  return { id, scripted };
}

async function ended(id: number) {
  let sync = await getSync(id);
  await eventually(async () => (sync = await getSync(id)).status !== 'running');
  await runner.idle();
  return sync;
}

const reply = (text: string, isError = false) => ({
  type: 'result',
  result: text,
  is_error: isError,
  total_cost_usd: 0.02,
});

test('a sync reads the calendar through a run that has every drafts-only layer', async () => {
  const { id, scripted } = await startSync();
  const { args, env, cwd } = scripted.options;
  const flag = (name: string) => args[args.indexOf(name) + 1] ?? '';

  // The run's own token, for the hook to ask about each connector call. Never the app's.
  expect(env.DUET_RUN_TOKEN).toBeTruthy();
  expect(env.DUET_RUN_TOKEN).not.toBe(tokens.app);
  expect(JSON.stringify(scripted.options)).not.toContain(tokens.app);
  expect(flag('--settings')).toContain('drafts-only.mjs');
  expect(flag('--permission-prompts')).toBe('none');
  expect(flag('--append-system-prompt')).toMatch(/\S/);
  expect(cwd).toBe(config.defaultCwd);
  const prompt = flag('-p');
  expect(prompt).toContain('[Calendar sync from duet-lite');
  expect(prompt).toContain(`start between ${WEEK.from} and ${WEEK.to}`);
  expect(prompt).toContain('- BUD: Budget 2027 — Keep spending flat.');
  expect(prompt).not.toContain('OLD');

  scripted.write(
    reply(
      '```json\n' +
        JSON.stringify({
          calendar: [
            {
              id: 'evt-1',
              title: 'Budget review',
              start: '2027-02-02T15:00:00Z',
              end: '2027-02-02T15:30:00Z',
              attendees: [{ name: 'Jordan Park', email: 'jordan@example.com', self: false }],
              project: 'bud',
            },
          ],
          recordings: [],
          notes: null,
        }) +
        '\n```',
    ),
  );
  scripted.exit(0);

  const sync = await ended(id);
  expect(sync.status).toBe('done');
  expect(sync.summary).toMatch(/^1 new/);
  expect(sync.runId).not.toBeNull();
  const run = await getRun(sync.runId ?? 0);
  expect(run).toMatchObject({ kind: 'calendar-sync', status: 'done', costUsd: 0.02 });
  expect([run.taskId, run.meetingId, run.conversationId]).toEqual([null, null, null]);
  const meetings = zMeeting.array().parse((await call({ url: '/api/meetings' })).json());
  const meeting = meetings.find((m) => m.calendarEventId === 'evt-1');
  expect(meeting).toMatchObject({ title: 'Budget review', suggestedProjectId: project.id });
});

test('a calendar Claude couldn’t reach fails the sync, and its summary has Claude’s note', async () => {
  const { id, scripted } = await startSync();
  scripted.write(
    reply(JSON.stringify({ calendar: null, recordings: null, notes: 'No calendar is connected.' })),
  );
  scripted.exit(0);
  const sync = await ended(id);
  expect(sync.status).toBe('failed');
  expect(sync.error).toBe('Couldn’t read the calendar.');
  expect(sync.summary).toContain('No calendar is connected.');
});

test('a reply with no calendar in it fails the sync and its run', async () => {
  const { id, scripted } = await startSync();
  scripted.write(reply('I looked, but here is a poem instead.'));
  scripted.exit(0);
  const sync = await ended(id);
  expect(sync.status).toBe('failed');
  expect(sync.error).toBe('Claude’s reply had no calendar in it.');
  expect((await getRun(sync.runId ?? 0)).status).toBe('failed');
});

test('a run that fails fails the sync, saying why', async () => {
  const { id, scripted } = await startSync();
  scripted.write(reply('Claude is over its usage limit.', true));
  scripted.exit(1);
  const sync = await ended(id);
  expect(sync).toMatchObject({ status: 'failed', error: 'Claude is over its usage limit.' });
});

test('stopping a sync stops its run, and saves nothing', async () => {
  const { id, scripted } = await startSync();
  await eventually(async () => (await getSync(id)).runId !== null);
  const response = await call({
    method: 'PATCH',
    url: `/api/calendar-syncs/${String(id)}`,
    payload: { status: 'stopped' },
  });
  expect(response.statusCode, response.body).toBe(200);
  await eventually(() => scripted.isStopped);
  await runner.idle();
  const sync = await getSync(id);
  expect(sync.status).toBe('stopped');
  expect((await getRun(sync.runId ?? 0)).status).toBe('stopped');
});

test('its run may read the calendar, but a Slack send is blocked, never held for approval', async () => {
  const { id, scripted } = await startSync();
  const token = scripted.options.env.DUET_RUN_TOKEN ?? '';
  const check = async (tool: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tool-checks',
      headers: { host: 'localhost:4320', authorization: `Bearer ${token}` },
      payload: { tool, input: { channel: 'C1', text: 'Hi' } },
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<{ decision: string; approvalId: number | null }>();
  };
  expect((await check('mcp__google-calendar__list_events')).decision).toBe('allow');
  expect(await check('mcp__google-calendar__create_event')).toMatchObject({ decision: 'block' });
  const before = await db.approval.count();
  expect(await check('mcp__slack__slack_send_message')).toMatchObject({
    decision: 'block',
    approvalId: null,
  });
  expect(await db.approval.count()).toBe(before);
  scripted.write(reply(JSON.stringify({ calendar: [], recordings: [] })));
  scripted.exit(0);
  expect((await ended(id)).status).toBe('done');
});
