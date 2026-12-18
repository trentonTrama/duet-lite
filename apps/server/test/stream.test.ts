// Reading the CLI's stream-json output: what the app shows while a run goes on, and how it ended.
import { expect, test } from 'vitest';
import { StreamReader } from '../src/runner/stream.ts';

const line = (event: object) => JSON.stringify(event);

test('says what Claude is doing: the tool and what it works on, then writing', () => {
  const reader = new StreamReader();
  const tool = (name: string, input: object) =>
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  expect(reader.read(tool('Read', { file_path: '/work/venues.md' })).activity).toBe(
    'Read · /work/venues.md',
  );
  expect(reader.read(tool('Bash', { command: 'ls\nrm -rf' })).activity).toBe('Bash · ls');
  expect(reader.read(tool('WebSearch', {})).activity).toBe('WebSearch');
  const text = line({
    type: 'assistant',
    message: { content: [{ type: 'text', text: 'Found three.' }] },
  });
  expect(reader.read(text).activity).toBe('Writing…');
  expect(
    reader.read(line({ type: 'system', subtype: 'status', status: 'compacting' })).activity,
  ).toBe('Compacting context…');
});

test('reads what the run has to work with, and its session, once', () => {
  const reader = new StreamReader();
  const init = line({
    type: 'system',
    subtype: 'init',
    session_id: 'sess-13',
    tools: ['Read', 'mcp__slack__send_message', 'mcp__calendar__list_events'],
    mcp_servers: [{ name: 'Slack', status: 'connected' }],
    skills: ['a', 'b'],
    plugins: [{ name: 'docs' }],
    permissionMode: 'auto',
  });
  expect(reader.read(init)).toEqual({
    sessionId: 'sess-13',
    tools: ['Read', 'mcp__slack__send_message', 'mcp__calendar__list_events'],
    environment: {
      mcpServers: [{ name: 'Slack', status: 'connected' }],
      mcpToolCount: 2,
      skillCount: 2,
      plugins: ['docs'],
      permissionMode: 'auto',
    },
  });
  expect(reader.read(line({ type: 'assistant', session_id: 'sess-13' }))).toEqual({});
});

test('ignores lines that aren’t events', () => {
  const reader = new StreamReader();
  for (const text of ['', 'Warning: something', '[1,2]', 'null'])
    expect(reader.read(text)).toEqual({});
});

test('ends with the result, its cost and how full the context is, leaving out subagents', () => {
  const reader = new StreamReader();
  const usage = (tokens: number, parent: string | null = null) =>
    line({
      type: 'assistant',
      parent_tool_use_id: parent,
      message: {
        usage: {
          input_tokens: tokens,
          cache_read_input_tokens: 1000,
          cache_creation_input_tokens: 5,
        },
      },
    });
  reader.read(usage(10));
  reader.read(usage(90_000, 'toolu_1'));
  reader.read(
    line({ type: 'result', session_id: 'sess-13', result: 'Done.', total_cost_usd: 0.25 }),
  );
  const outcome = reader.finish({ code: 0, error: null }, '');
  expect(outcome).toMatchObject({
    isError: false,
    text: 'Done.',
    sessionId: 'sess-13',
    costUsd: 0.25,
    contextTokens: 1015,
    compacted: null,
    cliTotals: null,
  });
  // What it used counts the subagent's turn, though the context doesn't.
  expect(outcome.counted.counted()).toEqual({
    unknown: { inputTokens: 90_010, outputTokens: 0, cacheReadTokens: 2000, cacheWriteTokens: 10 },
  });
});

test('after compacting, the context is what compacting left', () => {
  const reader = new StreamReader();
  reader.read(line({ type: 'assistant', message: { usage: { input_tokens: 150_000 } } }));
  reader.read(
    line({
      type: 'system',
      subtype: 'compact_boundary',
      compact_metadata: { pre_tokens: 150_000, post_tokens: 12_000 },
    }),
  );
  reader.read(line({ type: 'result', result: '' }));
  expect(reader.finish({ code: 0, error: null }, '')).toMatchObject({
    isError: false,
    contextTokens: 12_000,
    compacted: { preTokens: 150_000, postTokens: 12_000 },
  });
});

test('fails when the result says so, when not signed in, and when there is no result', () => {
  const failed = (
    events: object[],
    exit: { code: number | null; error: string | null } = { code: 0, error: null },
    stderr = '',
  ) => {
    const reader = new StreamReader();
    for (const event of events) reader.read(line(event));
    return reader.finish(exit, stderr);
  };
  expect(failed([{ type: 'result', result: 'Overloaded', is_error: true }]).isError).toBe(true);
  expect(failed([{ type: 'result', result: 'Failed to authenticate.' }]).isError).toBe(true);
  // Without a result, the last thing it said is the best clue.
  const text = {
    type: 'assistant',
    message: { content: [{ type: 'text', text: 'Halfway there' }] },
  };
  expect(failed([text], { code: 1, error: null })).toMatchObject({
    isError: true,
    text: 'claude exited with code 1.\n\n```\nHalfway there\n```',
  });
  expect(failed([], { code: 1, error: null }, 'Error: no such flag')).toMatchObject({
    text: 'claude exited with code 1.\n\n```\nError: no such flag\n```',
  });
  expect(failed([], { code: null, error: "Couldn't run `claude`: ENOENT" }).text).toBe(
    "Couldn't run `claude`: ENOENT",
  );
});
