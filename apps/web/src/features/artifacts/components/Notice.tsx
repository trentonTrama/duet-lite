import type { ReactNode } from 'react';
import { Card } from '../../../components/ui/index.ts';

/** A loading, empty or error state, in a recessed well, with an optional way out. */
export function Notice({
  children,
  action,
  busy = false,
}: {
  children: ReactNode;
  action?: ReactNode;
  busy?: boolean;
}) {
  return (
    <Card variant="sunk" className="flex items-center gap-3 text-sm text-body" aria-busy={busy}>
      {/* Read out as it changes: an error, with its way out, as an alert. */}
      <p className="flex-1" role={action ? 'alert' : 'status'}>
        {children}
      </p>
      {action}
    </Card>
  );
}
