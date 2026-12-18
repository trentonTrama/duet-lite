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
  expect(account(counter, cli, 0.09, [], false)).toMatchObject({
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
  const { usage, costUsd, resume } = account(counter, cli, 0.12, [previous], true);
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
  const { costUsd, resume } = account(counter, cli, 0.18, [previous], true);
  expect(costUsd).toBe(0.18);
  expect(resume).toMatchObject({ tokens: 40_000, cacheWriteTokens: 40_000, isCold: true });
});

test('resumed with nothing saved to go by, a call well under the CLI’s totals gets its share', () => {
  const counter = new UsageCounter();
  counter.read(turn('m5', { input: 10, read: 10_000 }));
  const cli = totals(SONNET, 30, 0, 30_000, 0, 0.3);
  const { usage, costUsd } = account(counter, cli, 0.3, [], true);
  expect(usage[0]).toMatchObject({ inputTokens: 10, cacheReadTokens: 10_000 });
  expect(costUsd).toBeCloseTo(0.1, 2);
});

test('a call stopped before its result keeps its tokens, with no cost', () => {
  const counter = new UsageCounter();
  counter.read(turn('m1', { input: 15, output: 50, write: 20_000 }));
  const { usage, costUsd } = account(counter, null, null, [], false);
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
  expect(account(counter, null, 0.02, [], false).costUsd).toBe(0.02);
  expect(account(counter, null, 0.02, [], true).costUsd).toBeNull();
});

test('calls the stream doesn’t show, such as compacting, count toward a call that started its session', () => {
  const counter = new UsageCounter();
  counter.read(turn('m1', { input: 10, output: 200, read: 60_000 }));
  // Compacting read the whole conversation, and the stream never showed it.
  const cli = totals(SONNET, 210, 2_200, 260_000, 0, 0.24);
  const { costUsd, cliTotals } = account(counter, cli, 0.24, [], false);
  expect(costUsd).toBe(0.24);
  expect(cliTotals).toEqual(cli);
});

test('a resumed call that compacts takes away only what the CLI carried over', () => {
  const counter = new UsageCounter();
  counter.read(turn('m3', { input: 5, output: 100, read: 40_000 }));
  const previous = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  // What it counted, what it carried over, and a compaction on top.
  const cli = totals(SONNET, 220, 2_600, 260_000, 20_000, 0.3);
  expect(account(counter, cli, 0.3, [previous], true).costUsd).toBe(0.21);
});

test('a long resumed call the CLI didn’t carry over into isn’t taken for one it did', () => {
  const counter = new UsageCounter();
  for (let index = 0; index < 30; index++) {
    counter.read(turn(`m${String(index)}`, { input: 10, output: 300, read: 20_000 }));
  }
  // The previous call was small, so its totals are a sliver of this one's, but nothing was carried over.
  const previous = totals(SONNET, 5, 100, 10_000, 0, 0.01);
  const cli = totals(SONNET, 300, 9_000, 600_000, 0, 0.5);
  expect(account(counter, cli, 0.5, [previous], true).costUsd).toBe(0.5);
});

test('a stopped call leaves what it used for the next one to take away, not to pay for', () => {
  const previous = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  const stopped = new UsageCounter();
  stopped.read(turn('s1', { input: 5, output: 200, read: 40_000 }));
  const held = account(stopped, null, null, [previous], true).cliTotals;
  expect(held[SONNET]).toEqual({
    inputTokens: 20,
    outputTokens: 700,
    cacheReadTokens: 60_000,
    cacheWriteTokens: 20_000,
    costUsd: null,
  });

  const next = new UsageCounter();
  next.read(turn('n1', { input: 5, output: 100, read: 60_000 }));
  const cli = totals(SONNET, 25, 800, 120_000, 20_000, 0.2);
  const { usage } = account(next, cli, 0.2, [held, previous], true);
  expect(usage[0]).toMatchObject({ inputTokens: 5, outputTokens: 100, cacheReadTokens: 60_000 });
  // Its share of the cost, by what its tokens weigh against the CLI's totals.
  const weight = 5 + 100 * 5 + 60_000 * 0.1;
  const all = 25 + 800 * 5 + 120_000 * 0.1 + 20_000 * 1.25;
  expect(usage[0]?.costUsd).toBeCloseTo((0.2 * weight) / all, 6);
});

test('if a stopped call kept nothing, the next one goes by the call before it', () => {
  const previous = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  const held = totals(SONNET, 20, 700, 60_000, 20_000, 0.12);
  const next = new UsageCounter();
  next.read(turn('n1', { input: 5, output: 100, read: 20_000 }));
  // Carried over from `previous`: `held` is more than the CLI has beyond what this call counted.
  const cli = totals(SONNET, 20, 600, 40_000, 20_000, 0.11);
  expect(account(next, cli, 0.11, [held, previous], true).costUsd).toBe(0.02);
});

test('the stream and the CLI name a model differently, and it’s still one model', () => {
  const counter = new UsageCounter();
  counter.read(
    turn('m3', { input: 5, output: 100, read: 40_000 }, { model: `${SONNET}-20261101` }),
  );
  const previous = totals(SONNET, 15, 500, 20_000, 20_000, 0.09);
  const cli = totals(SONNET, 20, 600, 60_000, 20_000, 0.12);
  const { usage, costUsd } = account(counter, cli, 0.12, [previous], true);
  expect(usage.map((model) => model.model)).toEqual([SONNET]);
  expect(costUsd).toBe(0.03);
});
