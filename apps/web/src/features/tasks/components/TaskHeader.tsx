import type { Task, TaskStatus } from '@duet-lite/contract/types';
import { taskStatusLook } from '@duet-lite/design-system';
import { useRef, useState } from 'react';
import { Button, Select } from '../../../components/ui/index.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useTaskUpdate } from '../hooks/useTaskUpdate.ts';
import { DeleteTask } from './DeleteTask.tsx';
import { WrapUp } from './WrapUp.tsx';

const statuses = Object.keys(taskStatusLook) as TaskStatus[];

interface TaskHeaderProps {
  task: Task;
  onMarkUnread: () => void;
}

/**
 * Today's top line: `#12`, the title you can edit in place, Mark unread, the status (Done wraps it up)
 * and Delete.
 */
export function TaskHeader({ task, onMarkUnread }: TaskHeaderProps) {
  const { update } = useTaskUpdate(task.id);
  const [deleting, setDeleting] = useState(false);
  const [wrapping, setWrapping] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-2xl">
        <span className="font-mono text-md text-muted">#{task.id}</span>
        <Title task={task} />
      </h1>
      {task.isTitlePending && <span className="text-xs text-muted">Claude is naming it…</span>}
      <Button size="sm" variant="ghost" onClick={onMarkUnread} disabled={task.isUnread}>
        Mark unread
      </Button>
      <Select
        size="sm"
        aria-label="Status"
        value={task.status}
        onChange={(event) => {
          const status = event.target.value as TaskStatus;
          // Done opens the wrap-up first, as today; the menu shows the old status until it's saved.
          if (status === 'done' && task.status !== 'done') setWrapping(true);
          else update({ status });
        }}
      >
        {statuses.map((status) => (
          <option key={status} value={status}>
            {taskStatusLook[status].label}
          </option>
        ))}
      </Select>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setDeleting(true);
        }}
      >
        Delete
      </Button>
      <DeleteTask task={task} open={deleting} onOpenChange={setDeleting} />
      <WrapUp task={task} open={wrapping} onOpenChange={setWrapping} />
    </div>
  );
}

/**
 * The title, edited where it stands. Enter or leaving the field saves; Escape puts it back. A live
 * update never overwrites what's being typed.
 */
function Title({ task }: { task: Task }) {
  const { draft, setDraft, edited, discard } = useDraft(task.title);
  const { update } = useTaskUpdate(task.id);
  // Escape puts the title back and leaves: the blur that follows must not save the old draft.
  const cancelled = useRef(false);
  const save = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const title = draft.trim();
    if (!edited) return;
    if (!title) {
      discard();
      return;
    }
    // The saved title may differ from the draft (it's trimmed): rejoin it either way.
    update({ title }, { onSuccess: discard });
  };
  return (
    <input
      aria-label="Title"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          cancelled.current = true;
          discard();
          event.currentTarget.blur();
        }
      }}
      className="min-w-0 flex-1 truncate rounded-sm border border-transparent bg-transparent px-1 text-strong outline-none [transition:var(--transition-control)] hover:border-border focus:border-accent-400 focus:ring-3 focus:ring-focus"
    />
  );
}
