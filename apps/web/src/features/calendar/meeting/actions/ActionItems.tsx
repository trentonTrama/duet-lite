import type { Meeting } from '@duet-lite/contract/types';
import { useId } from 'react';
import { Button } from '../../../../components/ui/index.ts';
import { ActionItemForm } from './ActionItemForm.tsx';
import { ActionItemRow } from './ActionItemRow.tsx';
import { useActionItems } from './useActionItems.ts';

/** What the meeting agreed to do: open ones first, then done, then dismissed. */
export function ActionItems({ meeting }: { meeting: Meeting }) {
  const heading = useId();
  const items = useActionItems(meeting.id);
  const order = { open: 0, done: 1, dismissed: 2 };
  const sorted = [...(items.data ?? [])].sort((a, b) => order[a.status] - order[b.status]);
  const open = sorted.filter((item) => item.status === 'open').length;
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1">
      <h2 id={heading} className="text-md">
        Action items
        {items.isSuccess && sorted.length > 0 && (
          <span className="ml-2 font-mono text-xs font-normal text-muted">{open} open</span>
        )}
      </h2>
      {items.isPending && <p className="text-sm text-muted">Loading the action items…</p>}
      {items.isError && (
        <p role="alert" className="text-sm text-body">
          Couldn’t load the action items.{' '}
          <Button variant="link" onClick={() => void items.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {items.isSuccess && sorted.length === 0 && (
        <p className="text-sm text-muted">Nothing agreed yet. Add what people agree to do.</p>
      )}
      {sorted.length > 0 && (
        <ul className="flex flex-col divide-y divide-border-subtle">
          {sorted.map((item) => (
            <li key={item.id}>
              <ActionItemRow meeting={meeting} item={item} />
            </li>
          ))}
        </ul>
      )}
      {/* Nothing new is agreed at a cancelled meeting. What it agreed before still stands, so its
          items can still be done, changed and given TODOs. */}
      {!meeting.isCancelled && <ActionItemForm meeting={meeting} />}
    </section>
  );
}
