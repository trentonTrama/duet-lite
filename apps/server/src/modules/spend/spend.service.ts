// What the AI cost over a time: every run, and every quick call such as naming a task. Worked out, not stored.
import type { ModelUsage, RunResume, Spend, SpendArea } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { listStartedSince } from '../runs/runs.repository.ts';

/** One call, as the summary counts it. */
interface Spent {
  area: SpendArea;
  at: Date;
  costUsd: number | null;
  usage: ModelUsage[];
  resume: RunResume | null;
}

export async function getSpend(db: Database, since: string | undefined): Promise<Spend> {
  const from = since ? new Date(since) : null;
  const runs = await listStartedSince(db, from);
  const quick = await db.aiCall.findMany({ where: from ? { createdAt: { gte: from } } : {} });
  const spent: Spent[] = [
    ...runs.map((run) => ({
      area: areaOf(run),
      at: run.startedAt ?? new Date(0),
      costUsd: run.costUsd,
      usage: usageOf(run.usage),
      resume: (run.resume as RunResume | null) ?? null,
    })),
    ...quick.map((call) => ({
      area: 'naming' as const,
      at: call.createdAt,
      costUsd: call.costUsd,
      usage: usageOf(call.usage),
      resume: null,
    })),
  ];
  return summarize(from, spent);
}

function summarize(since: Date | null, spent: Spent[]): Spend {
  const areas = new Map<SpendArea, { costUsd: number; callCount: number }>();
  const models = new Map<string, ModelUsage>();
  const days = new Map<string, number>();
  const resumes = { count: 0, coldCount: 0, tokens: 0, costUsd: 0 };
  let costUsd = 0;
  for (const call of spent) {
    const cost = call.costUsd ?? 0;
    costUsd += cost;
    const area = areas.get(call.area) ?? { costUsd: 0, callCount: 0 };
    areas.set(call.area, { costUsd: area.costUsd + cost, callCount: area.callCount + 1 });
    const day = dayOf(call.at);
    days.set(day, (days.get(day) ?? 0) + cost);
    for (const model of call.usage) models.set(model.model, add(models.get(model.model), model));
    if (call.resume) {
      resumes.count += 1;
      if (call.resume.isCold) resumes.coldCount += 1;
      resumes.tokens += call.resume.tokens;
      resumes.costUsd += call.resume.costUsd ?? 0;
    }
  }
  return {
    since: since?.toISOString() ?? null,
    costUsd: round(costUsd),
    callCount: spent.length,
    resumes: { ...resumes, costUsd: round(resumes.costUsd) },
    byArea: [...areas]
      .map(([area, each]) => ({ area, costUsd: round(each.costUsd), callCount: each.callCount }))
      .sort((a, b) => b.costUsd - a.costUsd),
    byModel: [...models.values()].sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0)),
    byDay: [...days]
      .map(([day, cost]) => ({ day, costUsd: round(cost) }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}

/**
 * What a run worked on. A schedule's run counts as the schedule's, though it makes a task; a meeting's or a task's
 * conversation counts as the meeting's or the task's.
 */
function areaOf(run: {
  kind: string;
  taskId: number | null;
  meetingId: number | null;
  conversationId: number | null;
  scheduleId: number | null;
}): SpendArea {
  if (run.kind === 'calendar-sync') return 'calendar';
  if (run.scheduleId !== null) return 'schedules';
  if (run.meetingId !== null) return 'meetings';
  if (run.taskId !== null) return 'tasks';
  return run.conversationId !== null ? 'conversations' : 'tasks';
}

function add(sum: ModelUsage | undefined, model: ModelUsage): ModelUsage {
  if (!sum) return { ...model };
  const costUsd =
    sum.costUsd === null && model.costUsd === null
      ? null
      : round((sum.costUsd ?? 0) + (model.costUsd ?? 0));
  return {
    model: sum.model,
    inputTokens: sum.inputTokens + model.inputTokens,
    outputTokens: sum.outputTokens + model.outputTokens,
    cacheReadTokens: sum.cacheReadTokens + model.cacheReadTokens,
    cacheWriteTokens: sum.cacheWriteTokens + model.cacheWriteTokens,
    costUsd,
  };
}

const usageOf = (value: unknown): ModelUsage[] =>
  Array.isArray(value) ? (value as ModelUsage[]) : [];

/** The day in the server's time zone, which is the user's: duet-lite runs on their computer. */
function dayOf(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;
