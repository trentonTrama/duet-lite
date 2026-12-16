#!/usr/bin/env node
// Stand-in for the `claude` CLI in tests (DUET_CLAUDE_BIN): prints a minimal stream-json run and exits.
import process from 'node:process';

const session = 'fake-session-0001';
const out = (ev) => process.stdout.write(`${JSON.stringify(ev)}\n`);
out({
  type: 'system',
  subtype: 'init',
  session_id: session,
  tools: [],
  mcp_servers: [],
  skills: [],
  plugins: [],
  permissionMode: 'auto',
});
out({
  type: 'assistant',
  session_id: session,
  message: { content: [{ type: 'text', text: 'Done (fake run).' }], usage: { input_tokens: 10 } },
});
out({
  type: 'result',
  session_id: session,
  result: 'Done (fake run).',
  is_error: false,
  total_cost_usd: 0,
});
