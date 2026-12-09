// The PreToolUse hook (hooks/drafts-only.js): blocks sends, queues Slack/Jira calls for approval, and lets
// exactly one approved call through, once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'drafts-only.js');
const SLACK = 'mcp__claude_ai_Slack__slack_send_message';
const INPUT = { channel_id: 'C1', message: 'Ship it' };

function runHook(event, env = {}) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: typeof event === 'string' ? event : JSON.stringify(event),
    env: { PATH: process.env.PATH, ...env }, encoding: 'utf8',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'duet-hook-'));
const approvals = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

test('allows tools the policy does not block', () => {
  assert.equal(runHook({ tool_name: 'mcp__claude_ai_Slack__slack_read_channel', tool_input: {} }).code, 0);
  assert.equal(runHook({ tool_name: 'Bash', tool_input: { command: 'ls' } }).code, 0);
});

test('blocks drafts-only tools outright', () => {
  const r = runHook({ tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: {} }, { DUET_APPROVALS: tmpDir(), DUET_TASK_ID: '1' });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /blocked/);
});

test('fails closed on unreadable input', () => {
  assert.equal(runHook('not json').code, 2);
});

test('blocks Slack outside a duet-lite run', () => {
  const r = runHook({ tool_name: SLACK, tool_input: INPUT });
  assert.equal(r.code, 2);
});

test('queues a Slack call once per identical call', () => {
  const dir = tmpDir();
  const env = { DUET_APPROVALS: dir, DUET_TASK_ID: '7' };
  assert.equal(runHook({ tool_name: SLACK, tool_input: INPUT }, env).code, 2);
  assert.equal(runHook({ tool_name: SLACK, tool_input: { message: 'Ship it', channel_id: 'C1' } }, env).code, 2);
  const list = approvals(dir);
  assert.equal(list.length, 1);
  assert.deepEqual({ status: list[0].status, task: list[0].task, tool: list[0].tool }, { status: 'pending', task: '7', tool: SLACK });
});

test('lets the approved call through exactly once', () => {
  const dir = tmpDir();
  const id = 'abcd1234';
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, task: '7', tool: SLACK, input: INPUT, status: 'approved' }));
  const env = { DUET_APPROVALS: dir, DUET_TASK_ID: '7', DUET_APPROVAL_ID: id };

  const ok = runHook({ tool_name: SLACK, tool_input: INPUT }, env);
  assert.equal(ok.code, 0);
  assert.equal(JSON.parse(ok.stdout).hookSpecificOutput.permissionDecision, 'allow');
  assert.equal(approvals(dir).find((a) => a.id === id).status, 'used');

  // Replaying it is blocked and queued as a new approval.
  assert.equal(runHook({ tool_name: SLACK, tool_input: INPUT }, env).code, 2);
  assert.equal(approvals(dir).filter((a) => a.status === 'pending').length, 1);
});

test('blocks an approved id used for a different call, task or tool', () => {
  const dir = tmpDir();
  const id = 'feed5678';
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, task: '7', tool: SLACK, input: INPUT, status: 'approved' }));
  const base = { DUET_APPROVALS: dir, DUET_APPROVAL_ID: id };
  assert.equal(runHook({ tool_name: SLACK, tool_input: { ...INPUT, message: 'Ship it now' } }, { ...base, DUET_TASK_ID: '7' }).code, 2);
  assert.equal(runHook({ tool_name: SLACK, tool_input: INPUT }, { ...base, DUET_TASK_ID: '8' }).code, 2);
  assert.equal(runHook({ tool_name: 'mcp__claude_ai_Slack__slack_schedule_message', tool_input: INPUT }, { ...base, DUET_TASK_ID: '7' }).code, 2);
  assert.equal(approvals(dir).find((a) => a.id === id).status, 'approved');
});
