import type { Run } from '@duet-lite/contract/types';
import { Tooltip } from '../../../components/ui/index.ts';
import {
  describeTokens,
  formatTokens,
  formatUsd,
  modelName,
  sumRuns,
  totalTokens,
  type Spent,
} from '../usage.ts';

/**
 * What one run or several cost, as a small muted `$0.12`. Hovering or focusing it shows the tokens
 * each model used, and what picking up an earlier session cost. Nothing while nothing was used.
 */
export function Cost({
  runs,
  label,
}: {
  runs: Pick<Run, 'costUsd' | 'usage' | 'resume'>[];
  /** What the total is of, such as "Claude on this TODO". */
  label?: string;
}) {
  const spent = sumRuns(runs);
  if (spent.runCount === 0) return null;
  const shown =
    spent.costUsd === null
      ? `${formatTokens(totalTokens(spent.usage))} tokens`
      : formatUsd(spent.costUsd);
  return (
    <Tooltip content={<CostDetails spent={spent} label={label} />}>
      <button
        type="button"
        aria-label={`${label ? `${label}: ` : ''}${shown}`}
        className="rounded-sm font-mono text-2xs text-muted outline-none hover:text-strong focus-visible:ring-3 focus-visible:ring-focus"
      >
        {shown}
      </button>
    </Tooltip>
  );
}

/** One line for each thing, as the tooltip has room for. */
function CostDetails({ spent, label }: { spent: Spent; label?: string | undefined }) {
  const { usage, runCount, resumes } = spent;
  const several = usage.length > 1;
  return (
    <>
      {(label ?? runCount > 1) && (
        <span className="block">
          {label}
          {label && runCount > 1 ? ', ' : ''}
          {runCount > 1 ? `across ${String(runCount)} runs` : ''}
        </span>
      )}
      {usage.map((model) => (
        <span key={model.model} className="block">
          {modelName(model.model)} · {describeTokens(model) || 'no tokens'}
          {several && model.costUsd !== null ? ` · ${formatUsd(model.costUsd)}` : ''}
        </span>
      ))}
      {spent.costUsd === null && <span className="block">Claude didn’t say what it cost</span>}
      {resumes.count > 0 && <span className="block">{resumeLine(spent)}</span>}
    </>
  );
}

function resumeLine({ runCount, resumes }: Spent): string {
  const cost = resumes.costUsd === null ? '' : `, ${formatUsd(resumes.costUsd)}`;
  if (runCount === 1) {
    const cold = resumes.coldCount > 0 ? ' (cache had expired)' : '';
    return `Picked up the session: re-read ${formatTokens(resumes.tokens)} tokens${cost}${cold}`;
  }
  const times = resumes.count === 1 ? 'once' : `${String(resumes.count)} times`;
  const cold = resumes.coldCount > 0 ? `, ${String(resumes.coldCount)} with an expired cache` : '';
  return `Picked up a session ${times}${cold}: ${formatTokens(resumes.tokens)} tokens${cost}`;
}
