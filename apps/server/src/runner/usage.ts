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

/** With no earlier totals to go by, a CLI total this much past what the run counted was carried over. */
const CARRIED_OVER = 1.5;

/** How much of an earlier total must be left over, after what the run counted, to say it was carried over. */
const COVERED = 0.99;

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
 * What one call used and cost, and what the CLI will carry over to the session's next call.
 *
 * - `cli`: what its `result` said, or null if it ended without one (stopped, or it failed).
 * - `total`: the `result`'s cost, for a CLI that doesn't say it for each model.
 * - `earlier`: what the session's last few calls left the CLI holding, newest first, for a call that resumed it.
 * - `resumed`: whether it picked up an earlier session.
 */
export function account(
  counter: UsageCounter,
  cli: CliTotals | null,
  total: number | null,
  earlier: CliTotals[],
  resumed: boolean,
): Accounted & { cliTotals: CliTotals } {
  const counted = named(counter.counted(), cli);
  const before = resumed ? earlier : [];
  const usage = cli ? ownUsage(counted, cli, before, resumed) : fromCounted(counted);
  const costs = usage.map((model) => model.costUsd).filter((cost) => cost !== null);
  // Without a cost for each model, the total is this call's own only if it started its session.
  const fallback = cli === null && !resumed ? total : null;
  const costUsd = costs.length > 0 ? round(costs.reduce((sum, cost) => sum + cost, 0)) : fallback;
  // Without a `result`, the CLI still keeps what it used: what it held before, and what this call counted.
  const cliTotals = cli ?? plus(before[0] ?? {}, counted);
  return { usage, costUsd, resume: resumed ? resumeOf(counter, usage) : null, cliTotals };
}

/** This call's own share of the CLI's totals. */
function ownUsage(
  counted: Record<string, Tokens>,
  cli: CliTotals,
  earlier: CliTotals[],
  resumed: boolean,
): ModelUsage[] {
  // The CLI carries over only into a session it resumes, and then what it held when that session's last call ended.
  // That's usually the session's last run, but a stopped one may not have kept its own: so the newest that fits.
  const carried = earlier.find((before) => carriedOver(counted, cli, before));
  if (carried) {
    return Object.entries(cli).map(([model, total]) => {
      const before = carried[model];
      return before ? less(model, total, before) : modelUsage(model, total, total.costUsd);
    });
  }
  // Resumed with nothing to go by, as from a run kept before duet-lite saved these: a CLI total well past what
  // the call counted was carried over, so the call takes a share of the cost, by what its tokens weigh.
  const main = mainModel(counted);
  const isFar =
    main && readTokens(cli[main] ?? NONE) > readTokens(counted[main] ?? NONE) * CARRIED_OVER;
  if (resumed && earlier.length === 0 && isFar) {
    return Object.entries(counted).map(([model, tokens]) => {
      const total = cli[model];
      const share = total ? weigh(tokens) / Math.max(weigh(total), 1) : 0;
      return modelUsage(model, tokens, total?.costUsd == null ? null : total.costUsd * share);
    });
  }
  // Its own totals, calls the stream doesn't show (such as compacting) included. A model only the stream named
  // keeps its count with no cost.
  const own = Object.entries(cli).map(([model, total]) => modelUsage(model, total, total.costUsd));
  for (const [model, tokens] of Object.entries(counted)) {
    if (!(model in cli)) own.push(modelUsage(model, tokens, null));
  }
  return own;
}

/**
 * Whether the CLI's totals start from `before`: once what the call counted is taken away, what's left covers
 * `before`, for what it read and what it wrote. Calls the stream doesn't show only ever add to what's left.
 */
function carriedOver(counted: Record<string, Tokens>, cli: CliTotals, before: CliTotals): boolean {
  const main = mainModel(before);
  const was = main && before[main];
  const now = main && cli[main];
  if (!was || !now || readTokens(was) === 0) return false;
  const own = counted[main] ?? NONE;
  return (
    readTokens(now) - readTokens(own) >= readTokens(was) * COVERED &&
    now.outputTokens - own.outputTokens >= was.outputTokens * COVERED
  );
}

/** The stream's counts under the CLI's names for the same models, which may leave out a date or a context size. */
function named(counted: Record<string, Tokens>, cli: CliTotals | null): Record<string, Tokens> {
  const names = new Map(Object.keys(cli ?? {}).map((model) => [baseName(model), model]));
  const renamed: Record<string, Tokens> = {};
  for (const [model, tokens] of Object.entries(counted)) {
    const name = model in (cli ?? {}) ? model : (names.get(baseName(model)) ?? model);
    renamed[name] = add(renamed[name] ?? NONE, tokens);
  }
  return renamed;
}

const baseName = (model: string) => model.replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '');

/** What the CLI holds after adding a call it didn't report: a model it added to has no known cost. */
function plus(before: CliTotals, counted: Record<string, Tokens>): CliTotals {
  const totals: CliTotals = { ...before };
  for (const [model, tokens] of Object.entries(counted)) {
    totals[model] = { ...add(before[model] ?? NONE, tokens), costUsd: null };
  }
  return totals;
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
  const tokens: Tokens = {
    inputTokens: Math.max(0, total.inputTokens - before.inputTokens),
    outputTokens: Math.max(0, total.outputTokens - before.outputTokens),
    cacheReadTokens: Math.max(0, total.cacheReadTokens - before.cacheReadTokens),
    cacheWriteTokens: Math.max(0, total.cacheWriteTokens - before.cacheWriteTokens),
  };
  if (total.costUsd === null) return modelUsage(model, tokens, null);
  // An earlier total the CLI didn't report, such as a stopped run's, has no cost: price by what the tokens weigh.
  const cost =
    before.costUsd === null
      ? (total.costUsd * weigh(tokens)) / Math.max(weigh(total), 1)
      : Math.max(0, total.costUsd - before.costUsd);
  return modelUsage(model, tokens, cost);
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
