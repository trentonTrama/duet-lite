#!/usr/bin/env node
// PreToolUse hook for duet-lite Claude runs: blocks MCP tools that would send a
// message or change a shared tracker (Slack, email, Jira, ...). Draft tools are allowed.
// Exit code 2 = block; stderr is shown to Claude so it can produce a draft instead.
import { verdict } from './policy.js';

let raw = '';
process.stdin.on('data', (c) => (raw += c)).on('end', () => {
  let tool = '';
  try { tool = JSON.parse(raw).tool_name || ''; } catch { process.exit(0); }
  const reason = verdict(tool);
  if (reason) {
    process.stderr.write(
      `duet-lite policy: "${tool}" is blocked (${reason}). Do not send or post directly. ` +
      `Create a draft instead (use a *draft* tool if one exists) or include the full draft text in your final reply.`,
    );
    process.exit(2);
  }
  process.exit(0);
});
