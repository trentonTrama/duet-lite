import { listTasksOptions } from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, IconButton, Palette, Tooltip } from '../../../components/ui/index.ts';
import { useCommand } from '../../../lib/commands.ts';
import { StatusDot } from './TaskRow.tsx';

/**
 * Today's ranking: the number itself, then numbers that start with it, then titles with the
 * words in them; the most recently active first among equals, thirty at most.
 */
function jumpResults(tasks: readonly Task[], typed: string): Task[] {
  const query = typed.trim().toLowerCase().replace(/^#/, '');
  const words = query.split(/\s+/);
  const score = (task: Task) => {
    if (!query) return 1;
    const id = String(task.id);
    const title = task.title.toLowerCase();
    if (id === query) return 100;
    if (id.startsWith(query)) return 50;
    if (title.includes(query)) return 20;
    return words.every((word) => title.includes(word)) ? 10 : 0;
  };
  return tasks
    .map((task) => ({ task, score: score(task) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || b.task.lastActivityAt.localeCompare(a.task.lastActivityAt))
    .slice(0, 30)
    .map((hit) => hit.task);
}

/** The header's Jump to TODO button, and the palette it and ⌘K open, as today. */
export function JumpToTask() {
  const [open, setOpen] = useState(false);
  useCommand('jump', () => {
    setOpen(true);
  });
  return (
    <>
      <Tooltip content="Jump to TODO (⌘K)">
        <IconButton
          label="Jump to TODO"
          size="sm"
          onClick={() => {
            setOpen(true);
          }}
        >
          <Search />
        </IconButton>
      </Tooltip>
      {/* Outside the header, whose banner landmark mustn't hold the dialog. */}
      {createPortal(
        <Dialog open={open} onOpenChange={setOpen} title="Jump to TODO">
          {open && (
            <Jump
              onDone={() => {
                setOpen(false);
              }}
            />
          )}
        </Dialog>,
        document.body,
      )}
    </>
  );
}

function Jump({ onDone }: { onDone: () => void }) {
  const tasks = useQuery(listTasksOptions());
  const navigate = useNavigate();
  return (
    <Palette
      label="TODO"
      listLabel="TODOs"
      placeholder="Type a number or words…"
      results={(query) => jumpResults(tasks.data ?? [], query)}
      itemKey={(task) => task.id}
      onPick={(task) => {
        onDone();
        void navigate({ to: '/t/$taskId', params: { taskId: String(task.id) } });
      }}
      status={
        // A refetch that fails keeps the TODOs it had, so they're still offered.
        tasks.isPending ? 'Loading TODOs…' : !tasks.data ? 'Couldn’t load your TODOs.' : undefined
      }
      empty={tasks.data?.length ? 'No matching TODOs.' : 'No TODOs yet.'}
      renderItem={(task) => (
        <>
          <StatusDot status={task.status} />
          <span className="font-mono text-2xs text-muted">#{task.id}</span>
          <span className="min-w-0 flex-1 truncate text-strong">{task.title}</span>
        </>
      )}
    />
  );
}
