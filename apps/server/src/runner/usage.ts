// What a call to Claude used and cost, for each model, and what picking up its session cost.
//
// The CLI's `result` says what the session has cost so far, not what this call did: on `--resume` it can carry on
// from the totals its last call in that folder saved. So a run counts its own tokens from the messages it streams,
// and uses the CLI's totals to price them, taking away what the session's previous run already reported.
import type { ModelUsage, RunResume } from '@duet-lite/contract/types';

/** Tokens, as the API counts them. */
export interface Tokens {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** What the CLI's `result` says the session has used, for each model, with what it cost. */
export type CliTotals = Record<string, Tokens & { costUsd: number | null }>;

/** What a call used and cost, as a run keeps it. */
export interface Accounted {
  usage: ModelUsage[];
  costUsd: number | null;
  resume: RunResume | null;
}

interface ApiUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/** An `assistant` event, as far as counting goes. */
export interface AssistantMessage {
  parent_tool_use_id?: string | null;
  message?: { id?: string; model?: string; usage?: ApiUsage };
}

const NONE: Tokens = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/**
 * What a token costs against a fresh input token. The same for every Claude model, so a model's cost can be shared
 * out across its tokens without a price list.
 */
const WEIGHT: Tokens = {
  inputTokens: 1,
  outputTokens: 5,
  cacheReadTokens: 0.1,
  cacheWriteTokens: 1.25,
};

/** A CLI total this much past what the run counted means the CLI carried on from an earlier call. */
const CARRIED_OVER = 1.5;

/** Counts the tokens of the messages a call streams, its subagents' included. */
export class UsageCounter {
  // One message comes as several events, one a content block, each with the usage so far: the last one counts.
  private readonly messages = new Map<string, { model: string; tokens: Tokens }>();
  private firstId: string | null = null;
  private firstTurn: Tokens | null = null;
  private unnamed = 0;

  read(event: AssistantMessage): void {
    const { message } = event;
    if (!message?.usage) return;
    const tokens = tokensOf(message.usage);
    const id = message.id ?? `unnamed-${String(this.unnamed++)}`;
    this.messages.set(id, { model: message.model ?? 'unknown', tokens });
    if (!event.parent_tool_use_id && (this.firstId === null || id === this.firstId)) {
      this.firstId = id;
      this.firstTurn = tokens;
    }
  }

  /** The tokens counted for each model. */
  counted(): Record<string, Tokens> {
    const byModel: Record<string, Tokens> = {};
    for (const { model, tokens } of this.messages.values()) {
      byModel[model] = add(byModel[model] ?? NONE, tokens);
    }
    return byModel;
  }

  /** What the first turn read, on which a resumed session is read again. */
  first(): Tokens | null {
    return this.firstTurn;
  }
}

/** The `modelUsage` of a CLI `result`, or null if it has none. */
export function cliTotalsOf(modelUsage: unknown): CliTotals | null {
  if (!modelUsage || typeof modelUsage !== 'object') return null;
  const totals: CliTotals = {};
  for (const [model, value] of Object.entries(modelUsage as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const usage = value as Record<string, unknown>;
    totals[model] = {
      inputTokens: count(usage.inputTokens),
      outputTokens: count(usage.outputTokens),
      cacheReadTokens: count(usage.cacheReadInputTokens),
      cacheWriteTokens: count(usage.cacheCreationInputTokens),
      costUsd: typeof usage.costUSD === 'number' ? usage.costUSD : null,
    };
  }
  return Object.keys(totals).length > 0 ? totals : null;
}

/**
 * What one call used and cost.
 *
 * - `cli`: what its `result` said, or null if it ended without one (stopped, or it failed).
 * - `total`: the `result`'s cost, for a CLI that doesn't say it for each model.
 * - `previous`: what the session's previous call reported, for a call that resumed it.
 * - `resumed`: whether it picked up an earlier session.
 */
export function account(
  counter: UsageCounter,
  cli: CliTotals | null,
  total: number | null,
  previous: CliTotals | null,
  resumed: boolean,
): Accounted {
  const counted = counter.counted();
  const usage = cli ? ownUsage(counted, cli, previous) : fromCounted(counted);
  const costs = usage.map((model) => model.costUsd).filter((cost) => cost !== null);
  // Without a cost for each model, the total is this call's own only if it started its session.
  const fallback = cli === null && !resumed ? total : null;
  const costUsd = costs.length > 0 ? round(costs.reduce((sum, cost) => sum + cost, 0)) : fallback;
  return { usage, costUsd, resume: resumed ? resumeOf(counter, usage) : null };
}

/** This call's own share of the CLI's totals. */
function ownUsage(
  counted: Record<string, Tokens>,
  cli: CliTotals,
  previous: CliTotals | null,
): ModelUsage[] {
  const main = mainModel(counted);
  const ownMain = main ? readTokens(counted[main] ?? NONE) : 0;
  const cliMain = main ? readTokens(cli[main] ?? NONE) : 0;
  // Carried on from the previous call: what's left after taking it away is at least what this one counted.
  const previousMain = main && previous?.[main] ? readTokens(previous[main]) : null;
  if (previousMain !== null && cliMain - previousMain >= ownMain * 0.98) {
    return Object.entries(cli).map(([model, total]) => {
      const before = previous?.[model];
      return before ? less(model, total, before) : modelUsage(model, total, total.costUsd);
    });
  }
  // Carried on from a call that didn't report its totals, such as one that was stopped: a share of the cost, by
  // what this call's tokens weigh against the totals.
  if (main && cliMain > ownMain * CARRIED_OVER) {
    return Object.entries(counted).map(([model, tokens]) => {
      const total = cli[model];
      const share = total ? weigh(tokens) / Math.max(weigh(total), 1) : 0;
      return modelUsage(model, tokens, total?.costUsd == null ? null : total.costUsd * share);
    });
  }
  // Its own totals. A model only the stream named, such as a newer CLI's, keeps its count with no cost.
  const own = Object.entries(cli).map(([model, total]) => modelUsage(model, total, total.costUsd));
  for (const [model, tokens] of Object.entries(counted)) {
    if (!(model in cli)) own.push(modelUsage(model, tokens, null));
  }
  return own;
}

function fromCounted(counted: Record<string, Tokens>): ModelUsage[] {
  return Object.entries(counted).map(([model, tokens]) => modelUsage(model, tokens, null));
}

/** What the first turn read of the earlier session, and its share of what its model cost. */
function resumeOf(counter: UsageCounter, usage: ModelUsage[]): RunResume | null {
  const first = counter.first();
  if (!first) return null;
  const { cacheReadTokens, cacheWriteTokens } = first;
  const tokens = cacheReadTokens + cacheWriteTokens;
  const model = usage.find((each) => readTokens(each) >= tokens) ?? usage[0];
  const reading =
    cacheReadTokens * WEIGHT.cacheReadTokens + cacheWriteTokens * WEIGHT.cacheWriteTokens;
  const costUsd =
    model?.costUsd == null ? null : round((model.costUsd * reading) / Math.max(weigh(model), 1));
  return {
    tokens,
    cacheReadTokens,
    cacheWriteTokens,
    isCold: cacheWriteTokens > cacheReadTokens,
    costUsd,
  };
}

/** The model that read the most: the one the call ran on, rather than a subagent's or a helper's. */
function mainModel(counted: Record<string, Tokens>): string | null {
  let best: string | null = null;
  for (const [model, tokens] of Object.entries(counted)) {
    if (best === null || readTokens(tokens) > readTokens(counted[best] ?? NONE)) best = model;
  }
  return best;
}

function less(model: string, total: CliTotals[string], before: CliTotals[string]): ModelUsage {
  const cost = total.costUsd === null ? null : Math.max(0, total.costUsd - (before.costUsd ?? 0));
  return modelUsage(
    model,
    {
      inputTokens: Math.max(0, total.inputTokens - before.inputTokens),
      outputTokens: Math.max(0, total.outputTokens - before.outputTokens),
      cacheReadTokens: Math.max(0, total.cacheReadTokens - before.cacheReadTokens),
      cacheWriteTokens: Math.max(0, total.cacheWriteTokens - before.cacheWriteTokens),
    },
    cost,
  );
}

function modelUsage(model: string, tokens: Tokens, costUsd: number | null): ModelUsage {
  return {
    model,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    cacheReadTokens: tokens.cacheReadTokens,
    cacheWriteTokens: tokens.cacheWriteTokens,
    costUsd: costUsd === null ? null : round(costUsd),
  };
}

function tokensOf(usage: ApiUsage): Tokens {
  return {
    inputTokens: count(usage.input_tokens),
    outputTokens: count(usage.output_tokens),
    cacheReadTokens: count(usage.cache_read_input_tokens),
    cacheWriteTokens: count(usage.cache_creation_input_tokens),
  };
}

/** Everything read, fresh or cached: known from a message's start, unlike its output. */
const readTokens = (tokens: Tokens) =>
  tokens.inputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens;

const weigh = (tokens: Tokens) =>
  tokens.inputTokens * WEIGHT.inputTokens +
  tokens.outputTokens * WEIGHT.outputTokens +
  tokens.cacheReadTokens * WEIGHT.cacheReadTokens +
  tokens.cacheWriteTokens * WEIGHT.cacheWriteTokens;

const add = (a: Tokens, b: Tokens): Tokens => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
});

const count = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.round(value) : 0);

/** To a millionth of a dollar: enough for a sum of many small calls to come out right. */
const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;
