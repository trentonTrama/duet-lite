// Adding up what runs used, and saying it briefly: `$0.12`, `12.4k`, `Sonnet 5.5`.
import type { ModelUsage, Run } from '@duet-lite/contract/types';

/** What one or more runs used and cost, and what picking up their sessions cost. */
export interface Spent {
  costUsd: number | null;
  usage: ModelUsage[];
  runCount: number;
  resumes: { count: number; coldCount: number; tokens: number; costUsd: number | null };
}

/** Adds up runs. A run that used nothing, such as one stopped before it started, isn't counted. */
export function sumRuns(runs: Pick<Run, 'costUsd' | 'usage' | 'resume'>[]): Spent {
  const used = runs.filter((run) => run.costUsd !== null || run.usage.length > 0);
  const models = new Map<string, ModelUsage>();
  for (const run of used)
    for (const model of run.usage)
      models.set(model.model, addModel(models.get(model.model), model));
  const resumed = used.flatMap((run) => (run.resume ? [run.resume] : []));
  return {
    costUsd: sum(used.map((run) => run.costUsd)),
    usage: [...models.values()].sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0)),
    runCount: used.length,
    resumes: {
      count: resumed.length,
      coldCount: resumed.filter((resume) => resume.isCold).length,
      tokens: resumed.reduce((total, resume) => total + resume.tokens, 0),
      costUsd: sum(resumed.map((resume) => resume.costUsd)),
    },
  };
}

function addModel(sumSoFar: ModelUsage | undefined, model: ModelUsage): ModelUsage {
  if (!sumSoFar) return { ...model };
  return {
    model: model.model,
    inputTokens: sumSoFar.inputTokens + model.inputTokens,
    outputTokens: sumSoFar.outputTokens + model.outputTokens,
    cacheReadTokens: sumSoFar.cacheReadTokens + model.cacheReadTokens,
    cacheWriteTokens: sumSoFar.cacheWriteTokens + model.cacheWriteTokens,
    costUsd: sum([sumSoFar.costUsd, model.costUsd]),
  };
}

/** Null only if none of them is known. */
function sum(costs: (number | null)[]): number | null {
  const known = costs.filter((cost) => cost !== null);
  return known.length === 0 ? null : known.reduce((total, cost) => total + cost, 0);
}

/** `$0.12`, `$12.40`, or `<$0.01` for less than a cent. */
export function formatUsd(usd: number): string {
  if (usd > 0 && usd < 0.005) return '<$0.01';
  return `$${usd.toFixed(2)}`;
}

/** `950`, `12.4k`, `3.1M`. */
export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 1_000_000) return `${trim(tokens / 1000)}k`;
  return `${trim(tokens / 1_000_000)}M`;
}

const trim = (value: number) =>
  value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '');

/** `claude-sonnet-5-5` as `Sonnet 5.5`. A name it doesn't know stays as it is. */
export function modelName(model: string): string {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(model);
  if (!match?.[1] || !match[2]) return model;
  const family = match[1].charAt(0).toUpperCase() + match[1].slice(1);
  return `${family} ${match[2]}${match[3] ? `.${match[3]}` : ''}`;
}

/** What a model read and wrote: `12.4k in · 2.1k out · 140k cache read`, leaving out what's nothing. */
export function describeTokens(model: ModelUsage): string {
  const parts: [number, string][] = [
    [model.inputTokens, 'in'],
    [model.outputTokens, 'out'],
    [model.cacheReadTokens, 'cache read'],
    [model.cacheWriteTokens, 'cache write'],
  ];
  return parts
    .filter(([count]) => count > 0)
    .map(([count, what]) => `${formatTokens(count)} ${what}`)
    .join(' · ');
}

/** Everything a model read, fresh or cached, and wrote. */
export const totalTokens = (usage: ModelUsage[]) =>
  usage.reduce(
    (total, model) =>
      total +
      model.inputTokens +
      model.outputTokens +
      model.cacheReadTokens +
      model.cacheWriteTokens,
    0,
  );
