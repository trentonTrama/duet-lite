import { listTasksOptions } from '@duet-lite/contract/react-query';
import type { ActionItem, Meeting } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button, Checkbox, Dialog, Field, Select } from '../../../../components/ui/index.ts';
import { cn } from '../../../../lib/cn.ts';
import { day, parseYmd } from '../../dates.ts';
import { ActionItemForm } from './ActionItemForm.tsx';
import { useActionItemChanges } from './useActionItems.ts';

/** One action item: done or not, who and when, dismissed or not, and the TODO that does it. */
export function ActionItemRow({ meeting, item }: { meeting: Meeting; item: ActionItem }) {
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  const changes = useActionItemChanges(meeting);
  const dismissed = item.status === 'dismissed';
  const due = item.dueOn ? parseYmd(item.dueOn) : null;
  const set = (status: ActionItem['status']) => {
    changes.change.mutate({ path: { actionItemId: item.id }, body: { status } });
  };
  if (editing) {
    return (
      <ActionItemForm
        meeting={meeting}
        item={item}
        onDone={() => {
          setEditing(false);
        }}
      />
    );
  }
  return (
    <div
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 py-2', dismissed && 'opacity-60')}
    >
      <Checkbox
        label={
          <span className={cn('text-sm text-strong', item.status !== 'open' && 'line-through')}>
            {item.title}
          </span>
        }
        checked={item.status === 'done'}
        disabled={dismissed || changes.pending}
        onChange={(event) => {
          set(event.target.checked ? 'done' : 'open');
        }}
      />
      {item.owner && <span className="text-xs text-body">{item.owner}</span>}
      {due && <span className="font-mono text-2xs text-muted">due {day(due)}</span>}
      {dismissed && <span className="text-xs text-muted">dismissed</span>}
      <span className="flex-1" />
      {item.taskId !== null ? (
        <Link
          to="/t/$taskId"
          params={{ taskId: String(item.taskId) }}
          className="font-mono text-xs text-body underline hover:text-strong"
        >
          TODO #{item.taskId}
        </Link>
      ) : (
        !dismissed && (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={changes.pending}
              onClick={() => {
                changes.makeTask(item.id, item.title).catch(() => undefined);
              }}
              aria-label={`Make a TODO for ${item.title}`}
            >
              Make a TODO
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setLinking(true);
              }}
              aria-label={`Link a TODO to ${item.title}`}
            >
              Link a TODO
            </Button>
          </>
        )
      )}
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Change ${item.title}`}
        onClick={() => {
          setEditing(true);
        }}
      >
        Change
      </Button>
      {/* A done item is unticked, not dismissed: Restore reopens, which would lose that it's done. */}
      {item.status !== 'done' && (
        <Button
          size="sm"
          variant="ghost"
          disabled={changes.pending}
          onClick={() => {
            set(dismissed ? 'open' : 'dismissed');
          }}
          aria-label={`${dismissed ? 'Restore' : 'Dismiss'} ${item.title}`}
        >
          {dismissed ? 'Restore' : 'Dismiss'}
        </Button>
      )}
      {linking && (
        <LinkTask
          meeting={meeting}
          item={item}
          onClose={() => {
            setLinking(false);
          }}
        />
      )}
    </div>
  );
}

/** Picks a TODO that isn't closed to get the action item done. */
function LinkTask({
  meeting,
  item,
  onClose,
}: {
  meeting: Meeting;
  item: ActionItem;
  onClose: () => void;
}) {
  // Every TODO not closed: in progress and blocked ones are still work to be done.
  const tasks = useQuery({
    ...listTasksOptions(),
    select: (list) => list.filter((task) => task.status !== 'done' && task.status !== 'dismissed'),
  });
  const [taskId, setTaskId] = useState('');
  const [tried, setTried] = useState(false);
  const changes = useActionItemChanges(meeting);
  const link = () => {
    setTried(true);
    if (!taskId) return;
    changes.change.mutate(
      { path: { actionItemId: item.id }, body: { taskId: Number(taskId) } },
      { onSuccess: onClose },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Link a TODO"
      description={`The TODO that will get “${item.title}” done.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={changes.pending} onClick={link}>
            Link
          </Button>
        </>
      }
    >
      <Field
        label="TODO"
        error={
          tasks.isError
            ? 'Couldn’t load the TODOs.'
            : tried && !taskId
              ? 'Pick one first'
              : undefined
        }
      >
        <Select
          value={taskId}
          disabled={!tasks.data}
          onChange={(event) => {
            setTaskId(event.target.value);
          }}
        >
          <option value="">{tasks.isPending ? 'Loading the TODOs…' : 'Pick a TODO'}</option>
          {tasks.data?.map((task) => (
            <option key={task.id} value={task.id}>
              #{task.id} {task.title}
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
}
