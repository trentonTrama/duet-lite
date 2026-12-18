import { getSpendOptions } from '@duet-lite/contract/react-query';
import type { Spend, SpendArea } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { LoadError, Loading, Select } from '../../../components/ui/index.ts';
import { describeTokens, formatTokens, formatUsd, modelName } from '../usage.ts';

const periods = { week: 'Last 7 days', month: 'Last 30 days', all: 'All time' } as const;
type Period = keyof typeof periods;

const areas: Record<SpendArea, string> = {
  meetings: 'Meetings',
  tasks: 'TODOs',
  conversations: 'Conversations',
  schedules: 'Schedules',
  calendar: 'Calendar sync',
  naming: 'Naming TODOs and conversations',
};

/** From midnight, so a day's runs all count or none do. */
function sinceOf(period: Period): string | undefined {
  if (period === 'all') return undefined;
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (period === 'week' ? 6 : 29));
  return since.toISOString();
}

/**
 * What the AI has cost: the total, what picking up sessions again cost, and where it went, by
 * area, model and day. Read when shown; runs added meanwhile show the next time.
 */
export function SpendOverview() {
  const [period, setPeriod] = useState<Period>('month');
  // Worked out once a period is chosen, so the query's key stays the same while it's shown.
  const [since, setSince] = useState(() => sinceOf('month'));
  const spend = useQuery(getSpendOptions({ query: since ? { since } : {} }));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Select
          size="sm"
          aria-label="Period"
          value={period}
          onChange={(event) => {
            const chosen = event.target.value as Period;
            setPeriod(chosen);
            setSince(sinceOf(chosen));
          }}
        >
          {Object.entries(periods).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {spend.isPending ? (
        <Loading>Adding up what the AI cost…</Loading>
      ) : spend.isError ? (
        <LoadError
          error={spend.error}
          what="Couldn’t add up what the AI cost."
          onRetry={() => void spend.refetch()}
        />
      ) : (
        <Summary spend={spend.data} />
      )}
    </div>
  );
}

function Summary({ spend }: { spend: Spend }) {
  if (spend.callCount === 0) return <p className="text-sm text-muted">Nothing called the AI.</p>;
  const { resumes } = spend;
  return (
    <>
      <p className="text-sm text-body">
        <span className="font-mono text-2xl text-strong">{formatUsd(spend.costUsd)}</span> across{' '}
        {spend.callCount} {spend.callCount === 1 ? 'call' : 'calls'}.
      </p>
      <p className="text-sm text-body">
        {resumes.count === 0
          ? 'No run picked up an earlier session.'
          : `Picking up earlier sessions: ${String(resumes.count)} ${resumes.count === 1 ? 'time' : 'times'}` +
            (resumes.coldCount > 0
              ? ` (${String(resumes.coldCount)} after the cache had expired)`
              : '') +
            `, re-reading ${formatTokens(resumes.tokens)} tokens for ${formatUsd(resumes.costUsd)}.`}
      </p>
      <Table
        caption="By area"
        head={['Area', 'Calls', 'Cost']}
        rows={spend.byArea.map((area) => [
          areas[area.area],
          String(area.callCount),
          formatUsd(area.costUsd),
        ])}
      />
      <Table
        caption="By model"
        head={['Model', 'Tokens', 'Cost']}
        rows={spend.byModel.map((model) => [
          <span title={model.model}>{modelName(model.model)}</span>,
          describeTokens(model),
          model.costUsd === null ? '—' : formatUsd(model.costUsd),
        ])}
      />
      <Table
        caption="By day"
        head={['Day', 'Cost']}
        rows={spend.byDay.map((day) => [dayLabel(day.day), formatUsd(day.costUsd)])}
      />
    </>
  );
}

/** `Thu, Dec 10`, from the server's `2026-12-10`, a day not a moment. */
function dayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, date ?? 1).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  if (rows.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-md border border-border-subtle bg-card">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="px-3 pt-2 text-left font-mono text-2xs tracking-caps text-muted uppercase">
          {caption}
        </caption>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th
                key={cell}
                scope="col"
                className={`border-b border-border px-3 py-2 font-medium text-strong ${i > 0 ? 'text-right' : ''}`}
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-border-subtle last:border-0">
              {row.map((cell, i) => (
                <td
                  key={i}
                  className={`px-3 py-2 text-body ${i > 0 ? 'text-right font-mono text-xs' : ''}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
