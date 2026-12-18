// Quick calls to Claude that aren't runs, such as naming a task: what each used and cost, for the spend summary.
import type { Database } from '../../db/database.ts';
import type { Outcome } from '../../runner/stream.ts';
import { account } from '../../runner/usage.ts';

export type QuickCallKind = 'task-title' | 'conversation-title';

/**
 * Keeps what a quick call used. Its session isn't kept, so the CLI's totals are its own. Not keeping it mustn't
 * stop what the call was for.
 */
export async function recordQuickCall(
  db: Database,
  kind: QuickCallKind,
  outcome: Outcome,
): Promise<void> {
  const { usage, costUsd } = account(
    outcome.counted,
    outcome.cliTotals,
    outcome.costUsd,
    [],
    false,
  );
  if (usage.length === 0 && costUsd === null) return;
  await db.aiCall
    .create({ data: { kind, area: 'naming', usage, costUsd } })
    .catch((error: unknown) => {
      process.stderr.write(`Couldn't keep what a quick call cost: ${String(error)}\n`);
    });
}
