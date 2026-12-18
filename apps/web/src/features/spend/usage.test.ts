import { expect, test } from 'vitest';
import { formatTokens, formatUsd, modelName, sumRuns } from './usage.ts';

const usage = (model: string, costUsd: number | null) => ({
  model,
  inputTokens: 10,
  outputTokens: 100,
  cacheReadTokens: 1000,
  cacheWriteTokens: 0,
  costUsd,
});

test('says money, tokens and models briefly', () => {
  expect(formatUsd(0.124)).toBe('$0.12');
  expect(formatUsd(0.001)).toBe('<$0.01');
  expect(formatUsd(0)).toBe('$0.00');
  expect(formatTokens(950)).toBe('950');
  expect(formatTokens(12_400)).toBe('12.4k');
  expect(formatTokens(140_000)).toBe('140k');
  expect(formatTokens(3_100_000)).toBe('3.1M');
  expect(modelName('claude-sonnet-5-5')).toBe('Sonnet 5.5');
  expect(modelName('claude-haiku-5-5-20261001')).toBe('Haiku 5.5');
  expect(modelName('claude-fable-5')).toBe('Fable 5');
  expect(modelName('gpt-x')).toBe('gpt-x');
});

test('adds up runs by model, leaving out ones that used nothing', () => {
  const spent = sumRuns([
    { costUsd: 0.1, usage: [usage('claude-sonnet-5-5', 0.1)], resume: null },
    {
      costUsd: 0.05,
      usage: [usage('claude-sonnet-5-5', 0.04), usage('claude-haiku-5-5', 0.01)],
      resume: {
        tokens: 500,
        cacheReadTokens: 0,
        cacheWriteTokens: 500,
        isCold: true,
        costUsd: 0.02,
      },
    },
    { costUsd: null, usage: [], resume: null },
  ]);
  expect(spent.runCount).toBe(2);
  expect(spent.costUsd).toBeCloseTo(0.15);
  expect(spent.usage.map((model) => [model.model, model.outputTokens])).toEqual([
    ['claude-sonnet-5-5', 200],
    ['claude-haiku-5-5', 100],
  ]);
  expect(spent.resumes).toEqual({ count: 1, coldCount: 1, tokens: 500, costUsd: 0.02 });
});

test('a run stopped before Claude said what it cost keeps its tokens, with no cost', () => {
  const spent = sumRuns([
    { costUsd: null, usage: [usage('claude-sonnet-5-5', null)], resume: null },
  ]);
  expect(spent.costUsd).toBeNull();
  expect(spent.usage[0]?.costUsd).toBeNull();
});
