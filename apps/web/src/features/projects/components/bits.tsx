import type { ProjectCounts } from '@duet-lite/contract/types';
import { cn } from '../../../lib/cn.ts';

/** A project's key, such as `OFF`, as today's badge: mono caps. */
export function ProjectKey({ value, large = false }: { value: string; large?: boolean }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-sm border border-border bg-paper-1 font-mono font-medium tracking-caps text-strong uppercase',
        large ? 'px-2 py-0.5 text-sm' : 'px-1.5 text-2xs',
      )}
    >
      {value}
    </span>
  );
}

/** `3 open · 1 closed`, then a bar of how much is closed, as today. */
export function ProjectProgress({
  counts,
  decorative = false,
}: {
  counts: ProjectCounts;
  /** Inside a link, where the counts beside it say the same and its value would join the name. */
  decorative?: boolean;
}) {
  return (
    <>
      <span className="font-mono text-2xs tracking-wide text-muted">
        {counts.open} open · {counts.closed} closed
      </span>
      {counts.tasks > 0 && (
        <span
          {...(decorative
            ? { 'aria-hidden': true }
            : {
                role: 'progressbar',
                'aria-label': `${counts.closed} of ${counts.tasks} closed`,
                'aria-valuemin': 0,
                'aria-valuemax': counts.tasks,
                'aria-valuenow': counts.closed,
              })}
          className="h-1 w-16 overflow-hidden rounded-full bg-paper-2 inset-shadow-press"
        >
          <span
            className="block h-full bg-ink-500"
            style={{ width: `${Math.round((100 * counts.closed) / counts.tasks)}%` }}
          />
        </span>
      )}
    </>
  );
}

/** How many things want a look, as today's count badge. */
export function UnreadCount({ count, label }: { count: number; label: string }) {
  if (!count) return null;
  return (
    <span className="ml-auto shrink-0 rounded-full bg-ink-900 px-1.5 font-mono text-2xs text-paper-0">
      <span aria-hidden>{count}</span>
      {/* A label on a plain span isn't read out, so the words are text. */}
      <span className="sr-only">{label}</span>
    </span>
  );
}
