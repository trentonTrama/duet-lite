import { syncStatusLook } from '@duet-lite/design-system';
import { RefreshCw } from 'lucide-react';
import { Badge, Button, Tooltip } from '../../../components/ui/index.ts';
import { fromNow } from '../dates.ts';
import type { useSync } from '../useSync.ts';
import { useNow } from '../useNow.ts';

type Sync = ReturnType<typeof useSync>;

/** Today's **↻ Sync** button: Claude reads this week from the calendar and recorders. */
export function SyncButton({ sync }: { sync: Sync }) {
  return (
    <Tooltip content="Pull this week from your calendar and recorders">
      <Button
        variant="ghost"
        size="sm"
        disabled={Boolean(sync.running) || sync.starting}
        onClick={sync.start}
      >
        <RefreshCw aria-hidden />
        Sync
      </Button>
    </Tooltip>
  );
}

/** The line under the week: what the sync is doing, or when this week last synced. */
export function SyncLine({ sync }: { sync: Sync }) {
  const now = useNow();
  const { running, failed, last } = sync;
  let line;
  if (sync.syncs.isPending) line = null;
  else if (sync.syncs.isError)
    line = (
      <>
        <span>Couldn’t load the syncs.</span>
        <Button variant="link" onClick={() => void sync.syncs.refetch()}>
          Try again
        </Button>
      </>
    );
  else if (running) {
    const look = syncStatusLook.running;
    line = (
      <>
        <Badge tone={look.tone} dot={look.dot}>
          {look.label}
        </Badge>
        <span className="min-w-0 flex-1 truncate">{running.activity ?? 'Syncing…'}</span>
        <Button variant="ghost" size="sm" onClick={sync.stop}>
          Stop
        </Button>
      </>
    );
  } else if (failed)
    line = (
      <span className="text-danger-600">Sync failed: {failed.error ?? 'no reason given'}</span>
    );
  else if (last)
    line = (
      <span>
        Synced {fromNow(new Date(last.finishedAt ?? last.createdAt), now)}
        {last.summary && ` · ${last.summary}`}
      </span>
    );
  else line = <span>Not synced yet</span>;
  return (
    // Read out as it changes, so a sync that ends is heard.
    <div
      role="status"
      aria-label="Sync"
      className="flex min-h-8 items-center gap-2 text-xs text-muted"
    >
      {line}
    </div>
  );
}
