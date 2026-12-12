import { listMemoriesOptions } from '@duet-lite/contract/react-query';
import type { Memory } from '@duet-lite/contract/types';
import { memoryStateLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from '@tanstack/react-router';
import { Pin, Plus } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  buttonVariants,
  Input,
  LoadError,
  Loading,
  ToggleTag,
} from '../../../components/ui/index.ts';
import { formatAgo } from '../../../lib/format.ts';
import {
  filterMemories,
  kindLabel,
  kindPlural,
  kinds,
  memoryState,
  toReview,
  type MemoryFilter,
} from '../kinds.ts';

const rowClass =
  'flex flex-col gap-1 rounded-md px-2 py-2 outline-none [transition:var(--transition-control)] hover:bg-paper-0 focus-visible:ring-3 focus-visible:ring-focus aria-[current=page]:bg-paper-0 aria-[current=page]:shadow-sm';

/**
 * The sidebar's list on Memory, as today's: New memory, About me & settings, a search, the
 * filters with the review count, then each memory.
 */
export function MemoryList() {
  const memories = useQuery(listMemoriesOptions());
  const { memoryId } = useParams({ strict: false });
  const { pathname } = useLocation();
  const [filter, setFilter] = useState<MemoryFilter>('all');
  const [search, setSearch] = useState('');
  const all = memories.data ?? [];
  const review = toReview(all).length;
  const archived = all.filter(({ status }) => status === 'archived').length;
  const filters: [MemoryFilter, string][] = [
    ['all', 'All'],
    ['review', review ? `To review ${String(review)}` : 'To review'],
    ...kinds.map((kind): [MemoryFilter, string] => [kind, kindPlural[kind]]),
    ...(archived ? [['archived', `Archived ${String(archived)}`] as [MemoryFilter, string]] : []),
  ];
  // A filter that's gone (the last archived one restored, say) falls back to All.
  const chosen = filters.some(([value]) => value === filter) ? filter : 'all';
  const shown = filterMemories(all, chosen, search);
  return (
    <div className="flex flex-col gap-1 p-2">
      <Link to="/mem/new" className={buttonVariants({ size: 'sm', className: 'mb-1 self-start' })}>
        <Plus aria-hidden /> New memory
      </Link>
      <Link to="/mem" aria-current={pathname === '/mem' ? 'page' : undefined} className={rowClass}>
        <span className="text-sm text-strong">About me &amp; settings</span>
        <span className="text-xs text-muted">What Claude gets on every run</span>
      </Link>
      <Input
        size="sm"
        type="search"
        aria-label="Search memory"
        placeholder="Search memory…"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
        }}
        className="mt-1"
      />
      <div role="group" aria-label="Show" className="flex flex-wrap gap-1 py-1">
        {filters.map(([value, label]) => (
          <ToggleTag
            key={value}
            selected={chosen === value}
            onClick={() => {
              setFilter(value);
            }}
          >
            {label}
          </ToggleTag>
        ))}
      </div>
      {memories.isPending ? (
        <Loading className="px-2">Loading memories…</Loading>
      ) : !memories.data ? (
        <LoadError
          className="px-2"
          error={memories.error}
          what="Couldn’t load the memories."
          onRetry={() => void memories.refetch()}
        />
      ) : shown.length === 0 ? (
        <p className="px-2 py-4 text-sm text-muted">
          {all.length ? (
            'Nothing matches.'
          ) : (
            <>
              No memories yet.
              <br />
              Claude saves what it learns as it works, or add your own.
            </>
          )}
        </p>
      ) : (
        <ul aria-label="Memories" className="flex flex-col gap-0.5">
          {shown.map((memory) => (
            <li key={memory.id}>
              <MemoryItem memory={memory} isCurrent={String(memory.id) === memoryId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MemoryItem({ memory, isCurrent }: { memory: Memory; isCurrent: boolean }) {
  const state = memoryState(memory);
  return (
    <Link
      to="/mem/$memoryId"
      params={{ memoryId: String(memory.id) }}
      aria-current={isCurrent ? 'page' : undefined}
      className={rowClass}
    >
      <span className="flex items-center gap-2">
        {memory.isPinned && (
          <Pin aria-label="Pinned: always sent first" className="size-3.5 shrink-0 text-muted" />
        )}
        <span
          className={`min-w-0 truncate text-sm ${state === 'archived' ? 'text-muted' : 'text-strong'}`}
        >
          {memory.title}
        </span>
        {state && (
          <Badge tone={memoryStateLook[state].tone} className="shrink-0">
            {memoryStateLook[state].label}
          </Badge>
        )}
      </span>
      <span className="flex flex-wrap gap-x-2 text-xs text-muted">
        <span>{kindLabel[memory.kind]}</span>
        <span>{memory.author === 'claude' ? 'by Claude' : 'by you'}</span>
        <span>{formatAgo(memory.updatedAt)}</span>
      </span>
    </Link>
  );
}
