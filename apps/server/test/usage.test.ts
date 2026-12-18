// What a call to Claude used and cost: its own tokens, counted as they stream, priced from the CLI's totals, which
// may carry on from the session's earlier calls.
import { expect, test } from 'vitest';
import { account, cliTotalsOf, UsageCounter, type CliTotals } from '../src/runner/usage.ts';

const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';

function turn(
  id: string,
  usage: { input?: number; output?: number; read?: number; write?: number },
  more: { model?: string; parent?: string } = {},
) {
  return {
    parent_tool_use_id: more.parent ?? null,
    message: {
      id,
      model: more.model ?? SONNET,
      usage: {
        input_tokens: usage.input ?? 0,
        output_tokens: usage.output ?? 0,
        cache_read_input_tokens: usage.read ?? 0,
        cache_creation_input_tokens: usage.write ?? 0,
      },
    },
  };
}

const totals = (
  model: string,
  input: number,
  output: number,
  read: number,
  write: number,
  costUsd: number,
): CliTotals => ({
  [model]: {
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: read,
    cacheWriteTokens: write,
    costUsd,
  },
});

test('counts each message once, by model, with its subagents', () => {
  const counter = new UsageCounter();
  // One message, two content blocks: the second carries the final usage.
  counter.read(turn('m1', { input: 10, output: 1, write: 20_000 }));
  counter.read(turn('m1', { input: 10, output: 300, write: 20_000 }));
  counter.read(turn('m2', { input: 5, output: 200, read: 20_000 }));
  counter.read(turn('s1', { input: 400, output: 50 }, { model: HAIKU, parent: 'toolu_1' }));
  expect(counter.counted()).toEqual({
    [SONNET]: {
      inputTokens: 15,
      outputTokens: 500,
      cacheReadTokens: 20_000,
      cacheWriteTokens: 20_000,
    },
    [HAIKU]: { inputTokens: 400, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
  });
  expect(counter.first()).toEqual({
    inputTokens: 10,
    outputTokens: 300,
    cacheReadTokens: 0,
    cacheWriteTokens: 20_000,
  });
});

test('reads the CLI’s totals for each model', () => {
  expect(
    cliTotalsOf({
      [SONNET]: {
        inputTokens: 15,
        outputTokens: 500,
        cacheReadInputTokens: 20_000,
        cacheCreationInputTokens: 20_000,
        webSearchRequests: 0,
        costUSD: 0.09,
      },
    }),
  ).toEqual(totals(SONNET, 15, 500, 20_000, 20_000, 0.09));
  expect(cliTotalsOf(undefined)).toBeNull();
  expect(cliTotalsOf({})).toBeNull();
});

test('a call that started its session costs what the CLI says', () => {
  const counter = new UsageCounter();
  counter.read(turn('m1', { input: 15, output: 500, read: 20_000, write: 20_000 }));
  const cli = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  expect(account(counter, cli, 0.09, null, false)).toEqual({
    usage: [
      {
        model: SONNET,
        inputTokens: 15,
        outputTokens: 500,
        cacheReadTokens: 20_000,
        cacheWriteTokens: 20_000,
        costUsd: 0.09,
      },
    ],
    costUsd: 0.09,
    resume: null,
  });
});

test('a resumed call takes away what the session’s previous call reported', () => {
  const counter = new UsageCounter();
  counter.read(turn('m3', { input: 5, output: 100, read: 40_000 }));
  const previous = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  const cli = totals(SONNET, 20, 600, 60_000, 20_000, 0.12);
  const { usage, costUsd, resume } = account(counter, cli, 0.12, previous, true);
  expect(usage).toEqual([
    {
      model: SONNET,
      inputTokens: 5,
      outputTokens: 100,
      cacheReadTokens: 40_000,
      cacheWriteTokens: 0,
      costUsd: 0.03,
    },
  ]);
  expect(costUsd).toBe(0.03);
  // A warm cache: all of it read from the cache, the whole run being that one turn.
  expect(resume).toMatchObject({ tokens: 40_000, cacheReadTokens: 40_000, isCold: false });
  expect(resume?.costUsd).toBeCloseTo((0.03 * 4000) / (5 + 500 + 4000), 6);
});

test('a resumed call the CLI didn’t carry on from costs what the CLI says, and a cold cache shows', () => {
  const counter = new UsageCounter();
  counter.read(turn('m3', { input: 5, output: 100, write: 40_000 }));
  counter.read(turn('m4', { input: 5, output: 400, read: 40_100 }));
  // The CLI started from nothing, so its totals are this call's alone, though the session had a previous call.
  const previous = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  const cli = totals(SONNET, 10, 500, 40_100, 40_000, 0.18);
  const { costUsd, resume } = account(counter, cli, 0.18, previous, true);
  expect(costUsd).toBe(0.18);
  expect(resume).toMatchObject({ tokens: 40_000, cacheWriteTokens: 40_000, isCold: true });
});

test('carried on from a call that never reported, a resumed call gets its share', () => {
  const counter = new UsageCounter();
  counter.read(turn('m5', { input: 10, read: 10_000 }));
  const cli = totals(SONNET, 30, 0, 30_000, 0, 0.3);
  const { usage, costUsd } = account(counter, cli, 0.3, null, true);
  expect(usage[0]).toMatchObject({ inputTokens: 10, cacheReadTokens: 10_000 });
  expect(costUsd).toBeCloseTo(0.1, 2);
});

test('a call stopped before its result keeps its tokens, with no cost', () => {
  const counter = new UsageCounter();
  counter.read(turn('m1', { input: 15, output: 50, write: 20_000 }));
  const { usage, costUsd } = account(counter, null, null, null, false);
  expect(usage).toEqual([
    {
      model: SONNET,
      inputTokens: 15,
      outputTokens: 50,
      cacheReadTokens: 0,
      cacheWriteTokens: 20_000,
      costUsd: null,
    },
  ]);
  expect(costUsd).toBeNull();
});

test('a CLI that gives only a total: it counts for a new session, not a resumed one', () => {
  const counter = new UsageCounter();
  counter.read(turn('m1', { input: 15 }));
  expect(account(counter, null, 0.02, null, false).costUsd).toBe(0.02);
  expect(account(counter, null, 0.02, null, true).costUsd).toBeNull();
});
