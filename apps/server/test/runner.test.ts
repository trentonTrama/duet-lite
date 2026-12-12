// The runner: starting `claude`, reading what it writes, one run at a time where it works, stopping, and what
// happens to runs when duet-lite quits and starts again.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Run } from '@duet-lite/contract/types';
import { expect, test, vi } from 'vitest';
import { spawnCli } from '../src/runner/cli.ts';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { runSettings, withPolicy } from '../src/runner/safety.ts';
import { cliArgs, type Invocation, type RunWork } from '../src/runner/work.ts';
import { FAKE_CLAUDE, RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const invocation = (cwd: string, more: Partial<Invocation> = {}): Invocation => ({
  prompt: 'Find three venues for the offsite.',
  systemPrompt: 'You are helping with a TODO.',
  cwd,
  resumeSessionId: null,
  addDirs: [],
  activity: 'Planning…',
  ...more,
});

function planWork(cwd: string, finish?: RunWork['finish']): RunWork {
  return { prepare: () => Promise.resolve(invocation(cwd)), finish };
}

const statusOf = async (db: Awaited<ReturnType<typeof runnerDatabase>>['db'], id: number) =>
  (await db.run.findUniqueOrThrow({ where: { id } })).status;

test('runs the fake claude, and saves how it went, its session and its log', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const events = new RecordingEvents();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events,
    cli: spawnCli(FAKE_CLAUDE),
  });
  const finish = vi.fn<NonNullable<RunWork['finish']>>(() => Promise.resolve());
  runner.register('plan', planWork(folder, finish));
  const { id: taskId } = await task('Book the offsite venue');

  const added = await runner.add({ agentId, kind: 'plan', taskId });
  expect(added.status).toBe('queued');
  await runner.idle();

  const run = await db.run.findUniqueOrThrow({ where: { id: added.id } });
  expect(run).toMatchObject({
    status: 'done',
    sessionId: 'fake-session-0001',
    costUsd: 0,
    contextTokens: 10,
    error: null,
    activity: null,
    logPath: path.join('runs', `${added.id}.log`),
    environment: {
      mcpServers: [],
      mcpToolCount: 0,
      skillCount: 0,
      plugins: [],
      permissionMode: 'auto',
    },
  });
  expect(run.startedAt).not.toBeNull();
  expect(run.finishedAt).not.toBeNull();
  expect(finish).toHaveBeenCalledOnce();
  expect(finish.mock.calls[0]?.[1]).toMatchObject({ isError: false, text: 'Done (fake run).' });
  expect(readFileSync(path.join(folder, 'runs', `${added.id}.log`), 'utf8')).toMatch(
    /"subtype":"init"[\s\S]*"type":"result"/,
  );
  // The app heard about each step, the last being the run as it ended.
  const runEvents = events.sent.filter((event) => event.type === 'run');
  expect(runEvents.map((event) => event.run.status)).toContain('running');
  expect(runEvents.at(-1)?.run).toMatchObject({ id: added.id, status: 'done' });
});

test('runs one at a time on each task, and side by side on different ones', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('plan', planWork(folder));
  const venue = await task('Book the offsite venue');
  const agenda = await task('Write the offsite agenda');

  const first = await runner.add({ agentId, kind: 'plan', taskId: venue.id });
  const second = await runner.add({ agentId, kind: 'reply', taskId: venue.id });
  runner.register('reply', planWork(folder));
  const other = await runner.add({ agentId, kind: 'plan', taskId: agenda.id });
  await cli.started(2);
  expect(await statusOf(db, first.id)).toBe('running');
  expect(await statusOf(db, other.id)).toBe('running');
  expect(await statusOf(db, second.id)).toBe('queued');

  cli.runs[0]?.exit();
  await cli.started(3);
  expect(await statusOf(db, second.id)).toBe('running');
  cli.runs[1]?.exit();
  cli.runs[2]?.exit();
  await runner.idle();
});

test('stops a running run, which stays stopped, and refuses to stop it again', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('plan', planWork(folder));
  const { id: taskId } = await task('Book the offsite venue');
  const added = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  cli.runs[0]?.write({ type: 'system', subtype: 'init', session_id: 'sess-venue' });

  const stopped = await runner.stop(added.id);
  expect(stopped.status).toBe('stopped');
  expect(cli.runs[0]?.isStopped).toBe(true);
  await runner.idle();
  const run = await db.run.findUniqueOrThrow({ where: { id: added.id } });
  expect(run).toMatchObject({ status: 'stopped', error: null, sessionId: 'sess-venue' });
  await expect(runner.stop(added.id)).rejects.toMatchObject({ status: 409 });
  await expect(runner.stop(9999)).rejects.toMatchObject({ status: 404 });
});

test('stops a waiting run before it starts', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('plan', planWork(folder));
  const { id: taskId } = await task('Book the offsite venue');
  const first = await runner.add({ agentId, kind: 'plan', taskId });
  const waiting = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);

  expect((await runner.stop(waiting.id)).status).toBe('stopped');
  cli.runs[0]?.succeed();
  await runner.idle();
  expect(cli.runs).toHaveLength(1);
  expect(await statusOf(db, first.id)).toBe('done');
  expect(await statusOf(db, waiting.id)).toBe('stopped');
});

test('fails a run that has nothing to do it, can’t start, or ends without a result', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const failed = async (runner: Runner, kind: Run['kind']) => {
    const { id: taskId } = await task('Book the offsite venue');
    const run = await runner.add({ agentId, kind, taskId });
    await runner.idle();
    return db.run.findUniqueOrThrow({ where: { id: run.id } });
  };

  const unknown = new Runner({ config, db, tokens: new Tokens(), events: new RecordingEvents() });
  expect(await failed(unknown, 'lessons')).toMatchObject({
    status: 'failed',
    error: 'duet-lite can’t do “lessons” runs yet.',
  });

  const missing = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli: spawnCli('/no/such/claude'),
  });
  missing.register('plan', planWork(folder));
  expect((await failed(missing, 'plan')).error).toMatch(/Couldn't run `\/no\/such\/claude`/);

  const throwing = new Runner({ config, db, tokens: new Tokens(), events: new RecordingEvents() });
  throwing.register('plan', {
    prepare: () => Promise.reject(new Error('That task has no folder.')),
  });
  expect(await failed(throwing, 'plan')).toMatchObject({
    status: 'failed',
    error: 'That task has no folder.',
  });

  const cli = scriptedCli();
  const silent = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  silent.register('plan', planWork(folder));
  const ending = failed(silent, 'plan');
  await cli.started(1);
  cli.runs[0]?.exit(1);
  expect((await ending).error).toMatch(/claude exited with code 1/);
});

test('a run that isn’t signed in fails, even though the CLI says it went well', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('plan', planWork(folder));
  const { id: taskId } = await task('Book the offsite venue');
  const run = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  cli.runs[0]?.write({
    type: 'result',
    result: 'Not logged in. Please run /login',
    is_error: false,
  });
  cli.runs[0]?.exit();
  await runner.idle();
  expect(await statusOf(db, run.id)).toBe('failed');
});

test('on startup, marks runs that were cut off as interrupted, then starts waiting ones', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const { id: taskId } = await task('Book the offsite venue');
  const cutOff = await db.run.create({
    data: { agentId, kind: 'plan', taskId, status: 'running' },
  });
  const waiting = await db.run.create({ data: { agentId, kind: 'plan', taskId } });

  const events = new RecordingEvents();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events,
    cli: spawnCli(FAKE_CLAUDE),
  });
  runner.register('plan', planWork(folder));
  await runner.resume();
  await runner.idle();
  expect(await db.run.findUniqueOrThrow({ where: { id: cutOff.id } })).toMatchObject({
    status: 'interrupted',
    activity: null,
  });
  expect(await statusOf(db, waiting.id)).toBe('done');
  expect(
    events.sent.some(
      (event) =>
        event.type === 'run' && event.run.id === cutOff.id && event.run.status === 'interrupted',
    ),
  ).toBe(true);
});

test('quitting interrupts running runs and starts no more', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('plan', planWork(folder));
  const { id: taskId } = await task('Book the offsite venue');
  const running = await runner.add({ agentId, kind: 'plan', taskId });
  const waiting = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);

  await runner.close();
  expect(await statusOf(db, running.id)).toBe('interrupted');
  expect(await statusOf(db, waiting.id)).toBe('queued');
  expect(cli.runs).toHaveLength(1);
});

test('refuses a run on a task and a meeting at once', async () => {
  const { config, db, agentId } = await runnerDatabase();
  const runner = new Runner({ config, db, tokens: new Tokens(), events: new RecordingEvents() });
  await expect(
    runner.add({ agentId, kind: 'plan', taskId: 1, meetingId: 1 }),
  ).rejects.toMatchObject({
    status: 400,
  });
});

test('asks the CLI for a stream it can read, in the session to carry on, with no one to ask for a yes', () => {
  const { config } = { config: { permissionMode: 'auto' } as Parameters<typeof cliArgs>[0] };
  const args = cliArgs(
    config,
    invocation('/work', { resumeSessionId: 'sess-13', addDirs: ['/docs'] }),
    ['mcp__gmail__send_message'],
  );
  expect(args).toEqual([
    '-p',
    'Find three venues for the offsite.',
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'auto',
    '--permission-prompts',
    'none',
    '--settings',
    runSettings(),
    '--append-system-prompt',
    withPolicy('You are helping with a TODO.'),
    '--add-dir',
    '/docs',
    '--resume',
    'sess-13',
    '--disallowedTools',
    'mcp__gmail__send_message',
  ]);
});

test('starts each run in its folder, with the clean environment and a token of its own until it ends', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase({ HOME: '/Users/alex' });
  const cli = scriptedCli();
  const tokens = new Tokens();
  const runner = new Runner({ config, db, tokens, events: new RecordingEvents(), cli });
  runner.register('plan', planWork(folder));
  const { id: taskId } = await task('Book the offsite venue');
  const run = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  const options = cli.runs[0]?.options;
  expect(options?.cwd).toBe(folder);
  const { DUET_RUN_TOKEN: token, DUET_API: api, ...rest } = options?.env ?? {};
  expect(rest).toEqual(config.claudeEnv);
  expect(api).toBe(`http://127.0.0.1:${String(config.port)}`);
  expect(token).toMatch(/^[a-f0-9]{48}$/);
  expect(tokens.runOf(token ?? '')).toBe(run.id);
  // The app's token reaches a run in no form: not its environment, not its arguments.
  expect(JSON.stringify(options)).not.toContain(tokens.app);
  // Nor the run's own in its arguments, which end up in process lists.
  expect(options?.args.join(' ')).not.toContain(token);

  cli.runs[0]?.succeed();
  await runner.idle();
  expect(tokens.runOf(token ?? '')).toBeUndefined();
});

test('a stopped or failed run’s token stops working too', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const tokens = new Tokens();
  const runner = new Runner({ config, db, tokens, events: new RecordingEvents(), cli });
  runner.register('plan', planWork(folder));
  const { id: taskId } = await task('Book the offsite venue');
  const stopped = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  await runner.stop(stopped.id);
  const failed = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(2);
  cli.runs[1]?.exit(1);
  await runner.idle();
  for (const started of cli.runs) {
    expect(tokens.runOf(started.options.env.DUET_RUN_TOKEN ?? '')).toBeUndefined();
  }
  expect(await statusOf(db, failed.id)).toBe('failed');
});

test('stops every run on a conversation about to be deleted, and waits until they have ended', async () => {
  const { config, db, agentId, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('reply', planWork(folder));
  const [offsite, other] = await Promise.all([
    db.conversation.create({ data: { title: 'Offsite ideas' } }),
    db.conversation.create({ data: { title: 'Lunch spots' } }),
  ]);
  const running = await runner.add({ agentId, kind: 'reply', conversationId: offsite.id });
  const waiting = await runner.add({ agentId, kind: 'reply', conversationId: offsite.id });
  const elsewhere = await runner.add({ agentId, kind: 'reply', conversationId: other.id });
  await cli.started(2);

  await runner.stopAllOn({ conversationId: offsite.id });
  expect(await statusOf(db, running.id)).toBe('stopped');
  expect(await statusOf(db, waiting.id)).toBe('stopped');
  expect(await statusOf(db, elsewhere.id)).toBe('running');
  expect(cli.runs.filter((run) => run.isStopped)).toHaveLength(1);
  cli.runs.find((run) => !run.isStopped)?.succeed();
  await runner.idle();
});
