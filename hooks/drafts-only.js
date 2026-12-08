#!/usr/bin/env node
// PreToolUse hook for duet-lite Claude runs: blocks MCP tools that would send a
// message or change a shared tracker (Slack, email, Jira, ...). Draft tools are allowed.
// Exit code 2 = block; stderr is shown to Claude so it can produce a draft instead.
//
// Slack and Jira calls (policy.approvable) can go out, but only one at a time with the user's approval:
// - in a normal run the call is blocked and saved to data/approvals/<id>.json as "pending";
// - the user approves it in duet-lite, which starts a run with DUET_APPROVAL_ID=<id>;
// - in that run, and only there, the call is allowed if tool and input match the approved ones exactly.
//   The approval is then marked "used", so it can't be replayed.
// Fails closed: any error blocks the call.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { verdict, approvable, canonical } from './policy.js';

const block = (msg) => { process.stderr.write(msg); process.exit(2); };
process.on('uncaughtException', (e) => block(`duet-lite policy: hook error (${e.message}); the call was blocked.`));

const DIR = process.env.DUET_APPROVALS;
const TASK = process.env.DUET_TASK_ID;
const APPROVED = process.env.DUET_APPROVAL_ID;

function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

let raw = '';
process.stdin.on('data', (c) => (raw += c)).on('end', () => {
  let tool = '', input = {};
  try { const ev = JSON.parse(raw); tool = ev.tool_name || ''; input = ev.tool_input || {}; }
  catch { block('duet-lite policy: could not read the tool call; it was blocked.'); }
  const reason = verdict(tool);
  if (!reason) process.exit(0);

  if (!approvable(tool) || !DIR || !TASK) {
    block(
      `duet-lite policy: "${tool}" is blocked (${reason}). Do not send or post directly. ` +
      `Create a draft instead (use a *draft* tool if one exists) or include the full draft text in your final reply.`,
    );
  }

  const key = canonical(input);

  // The run the user started by approving: allow exactly the approved call, once.
  if (APPROVED && /^[a-f0-9]+$/.test(APPROVED)) {
    const file = path.join(DIR, `${APPROVED}.json`);
    const a = readJson(file);
    if (a && a.status === 'approved' && a.task === TASK && a.tool === tool && canonical(a.input) === key) {
      writeJson(file, { ...a, status: 'used', usedAt: new Date().toISOString() });
      process.stdout.write(JSON.stringify({ hookSpecificOutput: {
        hookEventName: 'PreToolUse', permissionDecision: 'allow',
        permissionDecisionReason: `Approved by the user in duet-lite (approval ${APPROVED}).`,
      } }));
      process.exit(0);
    }
  }

  // Anything else: queue it for the user's approval (once per identical call) and block.
  fs.mkdirSync(DIR, { recursive: true });
  let id = null;
  for (const f of fs.readdirSync(DIR)) {
    if (!f.endsWith('.json')) continue;
    const a = readJson(path.join(DIR, f));
    if (a && a.status === 'pending' && a.task === TASK && a.tool === tool && canonical(a.input) === key) { id = a.id; break; }
  }
  if (!id) {
    id = crypto.randomBytes(4).toString('hex');
    writeJson(path.join(DIR, `${id}.json`), { id, task: TASK, tool, input, reason, status: 'pending', created: new Date().toISOString() });
  }
  block(
    `duet-lite policy: "${tool}" (${reason}) needs the user's approval, so it was NOT run. ` +
    `It is queued as approval ${id}, showing the user this exact call; it runs only if they approve it. ` +
    `Do not retry it or work around it. In your final reply, say in one line what is awaiting approval ` +
    `(approval ${id}), and carry on with the rest of the task.`,
  );
});
