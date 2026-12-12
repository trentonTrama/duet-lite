// Approvals: reading the Slack and Jira calls Claude asked to make, and the user's yes or no. A yes starts the one
// run that may make that exact call, once; a run that ends without it leaves the approval `failed`. Includes the
// approval case of the old app's test/api-security.test.js. Protected: a human reviews every change (CLAUDE.md).
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Approval } from '@duet-lite/contract/types';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { callKeyOf } from '../src/modules/approvals/approvals.repository.ts';
import { checkToolCall } from '../src/modules/approvals/tool-checks.service.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, eventually, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const SLACK = 'mcp__claude_ai_Slack__slack_send_message';
const INPUT = { channel_id: 'C1', message: 'Venue vote closes Friday.' };

const { config, db, agentId, task } = await runnerDatabase();
const tokens = new Tokens();
const events = new RecordingEvents();
const cli = scriptedCli();
const runner = new Runner({ config, db, events, tokens, cli });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());

const asApp = { 'x-duet-token': tokens.app };
const call = (options: InjectOptions) =>
  app.inject({ ...options, headers: { host: 'localhost:4320', ...options.headers } });
const decide = (id: number, payload: object, headers: Record<string, string> = asApp) =>
  call({ method: 'PATCH', url: `/api/approvals/${String(id)}`, payload, headers });
const statusOf = async (id: number) =>
  (await db.approval.findUniqueOrThrow({ where: { id } })).status;

/** A Slack call a run on a new task asked to make, `pending`. */
async function pending(title: string, input = INPUT) {
  const { id: taskId } = await task(title);
  const asker = await db.run.create({
    data: { agentId, kind: 'reply', status: 'done', taskId, sessionId: `sess-${title}` },
  });
  const approval = await db.approval.create({
    data: {
      runId: asker.id,
      taskId,
      tool: SLACK,
      input,
      callKey: callKeyOf(SLACK, input),
      reason: 'sends a message',
    },
  });
  return { taskId, asker, approval };
}

test('only the app can decide an approval', async () => {
  const { approval } = await pending('Announce the venue');
  const asRun = { authorization: `Bearer ${tokens.startRun(approval.runId)}` };
  for (const headers of [
    {} as Record<string, string>,
    asRun,
    { 'x-duet-token': 'f'.repeat(tokens.app.length) },
  ]) {
    expect((await decide(approval.id, { status: 'approved' }, headers)).statusCode).toBe(403);
  }
  tokens.endRun(approval.runId);
  expect(await statusOf(approval.id)).toBe('pending');
  expect(await db.run.count({ where: { approvalId: approval.id } })).toBe(0);

  const rejected = await decide(approval.id, {
    status: 'rejected',
    note: '  Wait for the budget.  ',
  });
  expect(rejected.statusCode).toBe(200);
  expect(rejected.json()).toMatchObject({ status: 'rejected', note: 'Wait for the budget.' });
  expect(rejected.json<Approval>().decidedAt).not.toBeNull();
  // Settled: no second decision.
  expect((await decide(approval.id, { status: 'approved' })).statusCode).toBe(409);
  expect((await decide(approval.id, { status: 'rejected' })).statusCode).toBe(409);
  expect((await decide(9999, { status: 'rejected' })).statusCode).toBe(404);
});

test('a yes sends that exact call once, in its task’s session, and the approval is then sent', async () => {
  const { taskId, approval } = await pending('Share the venue shortlist');
  const before = cli.runs.length;
  const response = await decide(approval.id, { status: 'approved' });
  expect(response.statusCode).toBe(200);
  const approved = response.json<Approval>();
  expect(approved).toMatchObject({ status: 'approved', sentAt: null });
  const sender = await db.run.findUniqueOrThrow({ where: { id: approved.sentByRunId ?? 0 } });
  expect(sender).toMatchObject({ kind: 'approved-call', approvalId: approval.id, taskId });
  expect(events.sent).toContainEqual(
    expect.objectContaining({ resource: 'approval', change: 'updated', id: approval.id }),
  );
  // A second yes while it's being sent is a conflict, not a second run.
  expect((await decide(approval.id, { status: 'approved' })).statusCode).toBe(409);

  await cli.started(before + 1);
  const started = cli.runs[before];
  const args = started?.options.args ?? [];
  expect(args[1]).toContain(`approval ${String(approval.id)}`);
  // The input as JSON, whatever order the database keeps its keys in (Postgres's jsonb sorts them).
  const shown = /```json\n([\s\S]*?)\n```/.exec(args[1] ?? '')?.[1] ?? '';
  expect(JSON.parse(shown)).toEqual(INPUT);
  expect(args[args.indexOf('--resume') + 1]).toBe('sess-Share the venue shortlist');

  // What the hook asks while the run makes the call: allowed once, then held again.
  const first = await checkToolCall(db, events, sender.id, { tool: SLACK, input: { ...INPUT } });
  expect(first).toMatchObject({ decision: 'allow', approvalId: approval.id });
  const again = await checkToolCall(db, events, sender.id, { tool: SLACK, input: { ...INPUT } });
  expect(again.decision).toBe('block');
  started?.succeed();
  await runner.idle();
  expect(await statusOf(approval.id)).toBe('sent');
});

test('a run that ends without the call leaves the approval failed, and a new yes retries it', async () => {
  const { approval } = await pending('Post the agenda');
  const before = cli.runs.length;
  await decide(approval.id, { status: 'approved' });
  await cli.started(before + 1);
  cli.runs[before]?.succeed();
  await runner.idle();
  expect(await statusOf(approval.id)).toBe('failed');
  // Its run is over: the call can't go out on the old yes.
  const old = await db.approval.findUniqueOrThrow({ where: { id: approval.id } });
  expect(
    await checkToolCall(db, events, old.sentByRunId ?? 0, { tool: SLACK, input: INPUT }),
  ).toMatchObject({ decision: 'block' });

  const retried = await decide(approval.id, { status: 'approved' });
  expect(retried.statusCode).toBe(200);
  expect(retried.json<Approval>().sentByRunId).not.toBe(old.sentByRunId);
  await cli.started(before + 2);
  cli.runs[before + 1]?.exit(1);
  await runner.idle();
  expect(await statusOf(approval.id)).toBe('failed');
});

test('a yes stopped before its run starts leaves the approval failed', async () => {
  const { taskId, approval } = await pending('Confirm the caterer');
  // Something else running in the task keeps the sending run waiting.
  const before = cli.runs.length;
  runner.register('reply', {
    prepare: () =>
      Promise.resolve({
        prompt: 'Reply.',
        systemPrompt: '',
        cwd: config.defaultCwd,
        resumeSessionId: null,
        addDirs: [],
        activity: 'Replying…',
      }),
  });
  await runner.add({ agentId, kind: 'reply', taskId });
  await cli.started(before + 1);
  const approved = (await decide(approval.id, { status: 'approved' })).json<Approval>();
  await runner.stop(approved.sentByRunId ?? 0);
  await eventually(async () => (await statusOf(approval.id)) === 'failed');
  cli.runs[before]?.succeed();
  await runner.idle();
});

test('lists approvals, everywhere they belong', async () => {
  const { taskId, asker, approval } = await pending('Book the offsite venue');
  const ids = (response: Awaited<ReturnType<typeof call>>) =>
    response.json<Approval[]>().map((one) => one.id);
  expect(ids(await call({ url: `/api/tasks/${String(taskId)}/approvals` }))).toEqual([approval.id]);
  expect(ids(await call({ url: `/api/runs/${String(asker.id)}/approvals` }))).toEqual([
    approval.id,
  ]);
  expect(ids(await call({ url: '/api/approvals?status=pending' }))).toContain(approval.id);
  expect(ids(await call({ url: '/api/approvals?status=sent' }))).not.toContain(approval.id);
  expect((await call({ url: `/api/approvals/${String(approval.id)}` })).json()).toMatchObject({
    id: approval.id,
    tool: SLACK,
    input: INPUT,
    status: 'pending',
  });
  for (const url of [
    '/api/tasks/9999/approvals',
    '/api/meetings/9999/approvals',
    '/api/conversations/9999/approvals',
    '/api/runs/9999/approvals',
    '/api/approvals/9999',
  ]) {
    expect((await call({ url })).statusCode, url).toBe(404);
  }
});
