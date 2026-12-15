import type { Task } from '@duet-lite/contract/types';
import {
  approvalStatusLook,
  runStatusLook,
  taskStatusLook,
  type StatusTone,
} from '@duet-lite/design-system';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { ago, plural } from '../../../lib/ago.ts';

const dotColor: Record<StatusTone, string> = {
  neutral: 'bg-ink-400',
  success: 'bg-success-600',
  warning: 'bg-warning-600',
  danger: 'bg-danger-600',
  info: 'bg-info-600',
};

/** A TODO's status as a small dot, named for screen readers. */
export function StatusDot({ status }: Pick<Task, 'status'>) {
  const look = taskStatusLook[status];
  return (
    <span
      role="img"
      aria-label={look.label}
      title={look.label}
      className={cn('size-2 shrink-0 self-center rounded-full', dotColor[look.tone])}
    />
  );
}

export function Running({ children = 'Claude working' }: { children?: ReactNode }) {
  const look = runStatusLook.running;
  return (
    <Badge tone={look.tone} dot={look.dot}>
      {children}
    </Badge>
  );
}

function ToApprove({ count }: { count: number }) {
  const look = approvalStatusLook.pending;
  return (
    <Badge tone={look.tone} title="Slack or Jira calls waiting for your approval">
      {count} to approve
    </Badge>
  );
}

/** `? 2`, as today, read out in words. */
export function QuestionCount({
  count,
  title = 'Open questions',
}: {
  count: number;
  title?: string;
}) {
  return (
    <Badge tone="warning" title={title}>
      <span aria-hidden>? {count}</span>
      <span className="sr-only">{plural(count, 'open question')}</span>
    </Badge>
  );
}

export function UnreadCount({ count, title }: { count: number; title: string }) {
  return (
    <span
      title={title}
      className="rounded-full bg-ink-900 px-1.5 font-mono text-3xs leading-4 text-paper-0"
    >
      <span aria-hidden>{count}</span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

export interface TaskRowProps {
  task: Task;
  projectKey: string | undefined;
  /** A sub-TODO, indented under its parent. */
  isKid?: boolean;
  /** Shown only for its sub-TODOs' sake. */
  isDimmed?: boolean;
  /** For a parent, what's said about its sub-TODOs takes the place of its own counts. */
  activity?: string;
  hideCounts?: boolean;
}

/** One TODO in the sidebar, as today: status, number, project, title and what's waiting. */
export function TaskRow({ task, projectKey, isKid, isDimmed, activity, hideCounts }: TaskRowProps) {
  const unread = task.isUnread ? Math.max(task.counts.unreadConversations, 1) : 0;
  return (
    <Link
      to="/t/$taskId"
      params={{ taskId: String(task.id) }}
      activeOptions={{ exact: false }}
      className={cn(
        'group block border-l-3 border-transparent py-2 pr-3 outline-none [transition:var(--transition-control)]',
        'hover:bg-paper-2 focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-inset',
        'aria-[current=page]:border-ink-900 aria-[current=page]:bg-paper-0',
        isKid ? 'pl-8' : 'pl-3',
        isDimmed && 'opacity-60',
      )}
    >
      <span className="flex items-baseline gap-2">
        <StatusDot status={task.status} />
        <span className="font-mono text-2xs text-muted">#{task.id}</span>
        {projectKey && (
          <span className="font-mono text-3xs tracking-caps text-muted uppercase">
            {projectKey}
          </span>
        )}
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-sm text-strong',
            task.isUnread ? 'font-bold' : 'font-medium',
            isKid && !task.isUnread && 'font-normal',
          )}
        >
          {task.title}
        </span>
        {unread > 0 && <UnreadCount count={unread} title={plural(unread, 'unread conversation')} />}
      </span>
      <span
        className={cn(
          'mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted',
          // A sub-TODO's details show when it's open or pointed at, as today.
          isKid &&
            'hidden group-hover:flex group-focus-visible:flex group-aria-[current=page]:flex',
        )}
      >
        {task.activeRunId !== null && <Running />}
        {!hideCounts && <span>{plural(task.counts.conversations, 'conversation')}</span>}
        {task.counts.pendingApprovals > 0 && <ToApprove count={task.counts.pendingApprovals} />}
        {task.counts.openQuestions > 0 && <QuestionCount count={task.counts.openQuestions} />}
        {!hideCounts && task.counts.documents > 0 && (
          <span>{plural(task.counts.documents, 'artifact')}</span>
        )}
        <span className="font-mono text-2xs">{ago(activity ?? task.lastActivityAt)}</span>
      </span>
    </Link>
  );
}
