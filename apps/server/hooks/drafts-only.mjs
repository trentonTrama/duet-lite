#!/usr/bin/env node
// PreToolUse hook for duet-lite's runs: before every connector call, it asks duet-lite whether the call may go out
// (POST /api/tool-checks, as the run, with the run's own token), and blocks it unless the answer is a clear `allow`.
// Exit code 2 blocks the call; stderr is shown to Claude, so it can write a draft instead.
//
// It is one of three independent layers keeping runs drafts-only (with the policy in the system prompt and
// --disallowedTools), so it never relies on the others, and it fails closed: no answer, a slow answer, an error or
// anything it can't read blocks the call. Plain JavaScript using only Node itself, so it runs wherever the CLI
// starts it. Protected: a human reviews every change (CLAUDE.md).
/* global process, fetch, URL, AbortSignal */
import { writeSync } from 'node:fs';

/** Long enough for duet-lite to save an approval on a busy machine; a hung server mustn't hang the run. */
const TIMEOUT_MS = 30_000;

// Written synchronously: exiting right after an ordinary write to a pipe can lose it.
function block(message) {
  writeSync(2, message);
  process.exit(2);
}

const failed = (error) =>
  block(
    `duet-lite policy: hook error (${error instanceof Error ? error.message : String(error)}); the call was blocked.`,
  );
process.on('uncaughtException', failed);
process.on('unhandledRejection', failed);

async function readStdin() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  return raw;
}

async function main() {
  let event;
  try {
    event = JSON.parse(await readStdin());
  } catch {
    block('duet-lite policy: could not read the tool call; it was blocked.');
  }
  const tool = typeof event?.tool_name === 'string' ? event.tool_name : '';
  const input = event?.tool_input ?? {};
  if (!tool || typeof input !== 'object' || Array.isArray(input)) {
    block('duet-lite policy: could not read the tool call; it was blocked.');
  }

  const api = process.env.DUET_API;
  const token = process.env.DUET_RUN_TOKEN;
  if (!api || !token) {
    block(
      `duet-lite policy: "${tool}" was blocked: this run can't ask duet-lite whether it may make it.`,
    );
  }

  const response = await fetch(new URL('/api/tool-checks', api), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ tool, input }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    block(
      `duet-lite policy: duet-lite didn't allow "${tool}" (${response.status}), so it was blocked.`,
    );
  }
  const verdict = await response.json();
  if (verdict?.decision !== 'allow') {
    block(
      typeof verdict?.message === 'string' && verdict.message
        ? verdict.message
        : `duet-lite policy: "${tool}" was blocked.`,
    );
  }
  // The one call the user approved: allowed outright, past the permission mode's own checks. Any other allowed call
  // goes on to those checks as if there were no hook.
  if (verdict.approvalId != null) {
    writeSync(
      1,
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason: verdict.message,
        },
      }),
    );
  }
  process.exit(0);
}

main().catch(failed);
