// The drafts-only hook (apps/server/hooks/drafts-only.mjs), run as the CLI runs it, against a real server: it blocks
// sends, holds Slack and Jira calls for approval, lets exactly one approved call through once, and fails closed.
// Every case of the old app's test/hook.test.js, and more. Protected: a human reviews every change (CLAUDE.md).
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { buildServer } from '../src/http/server.ts';
import { callKeyOf } from '../src/modules/approvals/approvals.repository.ts';
import { Tokens } from '../src/http/tokens.ts';
import { RecordingEvents, runnerDatabase } from './runner-helpers.ts';

const HOOK = path.resolve(import.meta.dirname, '../hooks/drafts-only.mjs');
const SLACK = 'mcp__claude_ai_Slack__slack_send_message';
const INPUT = { channel_id: 'C1', message: 'Ship it' };

const port = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const address = probe.address();
    probe.close(() => {
      resolve(typeof address === 'object' && address ? address.port : 0);
    });
  });
});
const { config, db, agentId, task } = await runnerDatabase({ PORT: String(port) });
const tokens = new Tokens();
const events = new RecordingEvents();
const app = await buildServer(config, db, { tokens, events });
await app.listen({ host: '127.0.0.1', port });
afterAll(() => app.close());
const API = `http://127.0.0.1:${String(port)}`;

const venue = await task('Book the offsite venue');
const agenda = await task('Plan the offsite agenda');

/** A running run, with the token its hook sends. */
async function runOn(taskId: number, data: { kind?: string; approvalId?: number } = {}) {
  const run = await db.run.create({
    data: { agentId, kind: 'reply', status: 'running', taskId, ...data },
  });
  return { id: run.id, token: tokens.startRun(run.id) };
}

function runHook(event: unknown, env: Record<string, string> = {}) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [HOOK], {
      env: { PATH: process.env.PATH ?? '', ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(typeof event === 'string' ? event : JSON.stringify(event));
  });
}
const asRun = (token: string) => ({ DUET_API: API, DUET_RUN_TOKEN: token });
const approvalsOf = (taskId: number) => db.approval.findMany({ where: { taskId } });

test('allows tools the policy does not block, leaving them to the permission mode', async () => {
  const { token } = await runOn(venue.id);
  for (const tool of ['mcp__claude_ai_Slack__slack_read_channel', 'Bash']) {
    const result = await runHook({ tool_name: tool, tool_input: {} }, asRun(token));
    expect(result, tool).toMatchObject({ code: 0, stdout: '' });
  }
});

test('blocks drafts-only tools outright, and asks for a draft', async () => {
  const { token } = await runOn(venue.id);
  const result = await runHook(
    { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: {} },
    asRun(token),
  );
  expect(result.code).toBe(2);
  expect(result.stderr).toMatch(/is blocked \(sends a message\).*Create a draft instead/);
});

test('fails closed on input it can’t read', async () => {
  const { token } = await runOn(venue.id);
  for (const event of [
    'not json',
    '[]',
    { tool_input: {} },
    { tool_name: SLACK, tool_input: [] },
  ]) {
    expect((await runHook(event, asRun(token))).code, JSON.stringify(event)).toBe(2);
  }
});

test('blocks a connector call outside a run duet-lite is watching', async () => {
  const { id, token } = await runOn(venue.id);
  const call = { tool_name: 'mcp__claude_ai_Slack__slack_read_channel', tool_input: {} };
  // No way to ask, a token that isn't one, and a run that has ended: blocked, even a call that would be allowed.
  expect((await runHook(call)).code).toBe(2);
  expect((await runHook(call, { DUET_API: API })).code).toBe(2);
  expect((await runHook(call, asRun('f'.repeat(token.length)))).code).toBe(2);
  tokens.endRun(id);
  expect((await runHook(call, asRun(token))).code).toBe(2);
  expect(await approvalsOf(venue.id)).toEqual([]);
});

test('fails closed when duet-lite can’t answer', async () => {
  const { token } = await runOn(venue.id);
  const call = { tool_name: 'mcp__claude_ai_Slack__slack_read_channel', tool_input: {} };
  const closed = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    });
  });
  const unreachable = await runHook(call, {
    DUET_API: `http://127.0.0.1:${String(closed)}`,
    DUET_RUN_TOKEN: token,
  });
  expect(unreachable.code).toBe(2);
  expect(unreachable.stderr).toMatch(/hook error.*blocked/);
  expect((await runHook(call, { DUET_API: 'not a url', DUET_RUN_TOKEN: token })).code).toBe(2);
});

test('holds a Slack call for approval, once per identical call', async () => {
  const { id, token } = await runOn(agenda.id);
  const first = await runHook({ tool_name: SLACK, tool_input: INPUT }, asRun(token));
  const again = await runHook(
    { tool_name: SLACK, tool_input: { message: 'Ship it', channel_id: 'C1' } },
    asRun(token),
  );
  expect(first.code).toBe(2);
  expect(again.code).toBe(2);
  const held = await approvalsOf(agenda.id);
  expect(held).toHaveLength(1);
  expect(held[0]).toMatchObject({ status: 'pending', runId: id, tool: SLACK, input: INPUT });
  expect(first.stderr).toContain(`queued as approval ${String(held[0]?.id)}`);
  expect(events.sent).toContainEqual(
    expect.objectContaining({ resource: 'approval', change: 'created', id: held[0]?.id }),
  );
});

/** An approved call, and the run the user started by approving it. */
async function approved(taskId: number) {
  const asker = await runOn(taskId);
  const approval = await db.approval.create({
    data: { runId: asker.id, taskId, tool: SLACK, input: INPUT, callKey: '', status: 'approved' },
  });
  const sender = await runOn(taskId, { kind: 'approved-call', approvalId: approval.id });
  await db.approval.update({
    where: { id: approval.id },
    data: { sentByRunId: sender.id, callKey: callKeyOf(SLACK, INPUT) },
  });
  return { approval, sender };
}

test('lets the approved call through exactly once', async () => {
  const { id: taskId } = await task('Announce the venue');
  const { approval, sender } = await approved(taskId);
  const ok = await runHook({ tool_name: SLACK, tool_input: INPUT }, asRun(sender.token));
  expect(ok.code).toBe(0);
  expect(JSON.parse(ok.stdout)).toMatchObject({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
  });
  const sent = await db.approval.findUniqueOrThrow({ where: { id: approval.id } });
  expect(sent.status).toBe('sent');
  expect(sent.sentAt).not.toBeNull();

  // Making it again is blocked, and held as a new approval.
  expect((await runHook({ tool_name: SLACK, tool_input: INPUT }, asRun(sender.token))).code).toBe(
    2,
  );
  const pending = (await approvalsOf(taskId)).filter((one) => one.status === 'pending');
  expect(pending).toHaveLength(1);
});

test('lets an approval through for no other call, run or tool', async () => {
  const { id: taskId } = await task('Share the offsite budget');
  const { approval, sender } = await approved(taskId);
  const other = await runOn(taskId);
  const tries = [
    [SLACK, { ...INPUT, message: 'Ship it now' }, sender.token],
    [SLACK, INPUT, other.token],
    ['mcp__claude_ai_Slack__slack_schedule_message', INPUT, sender.token],
  ] as const;
  for (const [tool, input, token] of tries) {
    expect((await runHook({ tool_name: tool, tool_input: input }, asRun(token))).code).toBe(2);
  }
  expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).status).toBe(
    'approved',
  );
  // And none once its run has ended.
  tokens.endRun(sender.id);
  await db.run.update({ where: { id: sender.id }, data: { status: 'done' } });
  const late = tokens.startRun(sender.id);
  expect((await runHook({ tool_name: SLACK, tool_input: INPUT }, asRun(late))).code).toBe(2);
  expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).status).toBe(
    'approved',
  );
});
