import {
  createTaskLinkMutation,
  deleteTaskLinkMutation,
  listSubtasksOptions,
  listTasksOptions,
  listTaskTaskLinksQueryKey,
  listTaskTaskLinksOptions,
} from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button, IconButton, useToast } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { ago, plural } from '../../../lib/ago.ts';
import { errorMessage } from '../hooks/useTaskUpdate.ts';
import { isClosed } from '../taskGroups.ts';
import { LinkPicker } from './LinkPicker.tsx';
import { NewTask } from './NewTask.tsx';
import { Running, StatusDot, UnreadCount } from './TaskRow.tsx';

/** A panel on the TODO's page: a heading, a count, an action, then its rows. */
function Panel({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="mt-4 rounded-lg border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        <h2 className="m-0 text-sm font-medium text-strong">{title}</h2>
        <span className="font-mono text-2xs text-muted">{count}</span>
        <span className="flex-1" />
        {action}
      </div>
      <ul className="m-0 list-none p-0">{children}</ul>
    </section>
  );
}

/** A related or sub-TODO: its status, number, title with the gist of Claude's latest message. */
function FamilyRow({ task, after }: { task: Task; after?: ReactNode }) {
  return (
    <li className="flex items-center border-b border-border last:border-b-0">
      <Link
        to="/t/$taskId"
        params={{ taskId: String(task.id) }}
        className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-sm outline-none [transition:var(--transition-control)] hover:bg-paper-1 focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-inset"
      >
        <StatusDot status={task.status} />
        <span className="font-mono text-2xs text-muted">#{task.id}</span>
        <span className={cn('min-w-0 flex-1 truncate text-strong', task.isUnread && 'font-bold')}>
          {task.title}
          {task.snippet && <span className="font-normal text-muted"> — {task.snippet}</span>}
        </span>
        {task.activeRunId !== null && <Running />}
        {task.isUnread && (
          <UnreadCount
            count={Math.max(task.counts.unreadConversations, 1)}
            title={plural(Math.max(task.counts.unreadConversations, 1), 'unread conversation')}
          />
        )}
        <span className="font-mono text-2xs text-muted">{ago(task.lastActivityAt)}</span>
      </Link>
      {after}
    </li>
  );
}

/** A top-level TODO's sub-TODOs, as today: each with its status and the gist of its latest message. */
export function SubTodos({ task }: { task: Task }) {
  const kids = useQuery(listSubtasksOptions({ path: { taskId: task.id } }));
  const [adding, setAdding] = useState(false);
  if (task.parentId !== null) return null;
  if (kids.isError)
    return (
      <p role="alert" className="mt-4 text-sm text-body">
        Couldn’t load the sub-TODOs.{' '}
        <Button size="sm" onClick={() => void kids.refetch()}>
          Try again
        </Button>
      </p>
    );
  if (!kids.data) return null;
  const add = (label: string) => (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => {
        setAdding(true);
      }}
    >
      {label}
    </Button>
  );
  const form = <NewTask open={adding} onOpenChange={setAdding} parent={task} />;
  if (!kids.data.length)
    return (
      <div className="mt-4">
        {add('+ Add sub-TODO')}
        {form}
      </div>
    );
  const closed = kids.data.filter(isClosed).length;
  return (
    <>
      <Panel title="Sub-TODOs" count={`${closed}/${kids.data.length} closed`} action={add('+ Add')}>
        {kids.data.map((kid) => (
          <FamilyRow key={kid.id} task={kid} />
        ))}
      </Panel>
      {form}
    </>
  );
}

/** TODOs linked to this one, both ways, with + Link and unlink, as today. */
export function RelatedTodos({ task }: { task: Task }) {
  const [picking, onPickingChange] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const links = useQuery(listTaskTaskLinksOptions({ path: { taskId: task.id } }));
  const tasks = useQuery(listTasksOptions());
  const all = tasks.data ?? [];
  const byId = new Map(all.map((other) => [other.id, other]));
  // A link is stored once and shows on both TODOs, so the other end may be either side.
  const related = (links.data ?? []).flatMap((link) => {
    const other = byId.get(link.taskId === task.id ? link.relatedTaskId : link.taskId);
    return other ? [{ link, other }] : [];
  });
  const refresh = () =>
    client.invalidateQueries({
      queryKey: listTaskTaskLinksQueryKey({ path: { taskId: task.id } }),
    });
  const add = useMutation({
    ...createTaskLinkMutation(),
    onSuccess: () => {
      onPickingChange(false);
      void refresh();
    },
    onError: (error) => {
      // Closed, so opening it again starts a fresh pick.
      onPickingChange(false);
      toast(errorMessage(error, 'Couldn’t link the TODOs. Try again.'));
    },
  });
  const remove = useMutation({
    ...deleteTaskLinkMutation(),
    onSuccess: () => void refresh(),
    onError: (error) => {
      toast(errorMessage(error, 'Couldn’t unlink the TODOs. Try again.'));
    },
  });

  const picker = picking && (
    <li className="p-3">
      <LinkPicker
        candidates={all.filter(
          (other) => other.id !== task.id && !related.some((r) => r.other.id === other.id),
        )}
        onPick={(relatedTaskId) => {
          add.mutate({ path: { taskId: task.id }, body: { relatedTaskId } });
        }}
        onCancel={() => {
          onPickingChange(false);
        }}
      />
    </li>
  );
  if (links.isError)
    return (
      <p role="alert" className="mt-4 text-sm text-body">
        Couldn’t load the related TODOs.{' '}
        <Button size="sm" onClick={() => void links.refetch()}>
          Try again
        </Button>
      </p>
    );
  // Until both have come, a link's other end may be missing: say nothing rather than "none".
  if (!links.data || !tasks.data) return null;
  if (!related.length && !picking)
    return (
      <div className="mt-4">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            onPickingChange(true);
          }}
        >
          + Link related TODO
        </Button>
      </div>
    );
  return (
    <Panel
      title="Related"
      count={String(related.length)}
      action={
        !picking && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onPickingChange(true);
            }}
          >
            + Link
          </Button>
        )
      }
    >
      {related.map(({ link, other }) => (
        <FamilyRow
          key={link.id}
          task={other}
          after={
            <IconButton
              size="sm"
              label={`Unlink #${other.id}`}
              className="mr-1"
              onClick={() => {
                remove.mutate({ path: { taskLinkId: link.id } });
              }}
            >
              <X />
            </IconButton>
          }
        />
      ))}
      {picker}
    </Panel>
  );
}
