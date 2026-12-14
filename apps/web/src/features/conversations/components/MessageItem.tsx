import type { Agent, Message } from '@duet-lite/contract/types';
import type { ReactNode } from 'react';
import { Markdown } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { shortWhen } from '../lib/time.ts';

/**
 * One message, in the design system's thread pattern: an agent's has a square ink avatar and its
 * handle in mono, the user's a round paper one. A note sits in a well, a wrap-up in an outlined
 * box; duet-lite's own status is a mono line between rules, and an error a danger line.
 */
export function MessageItem({
  message,
  agent,
  children,
}: {
  message: Message;
  agent: Agent | undefined;
  /** Under the message, such as the documents its run wrote. */
  children?: ReactNode;
}) {
  const { kind, body, createdAt } = message;
  if (kind === 'status')
    return (
      <li className="flex items-center gap-3 font-mono text-2xs tracking-caps text-muted uppercase">
        <span aria-hidden className="h-px flex-1 bg-border" />
        <span>{body}</span>
        <span aria-hidden className="h-px flex-1 bg-border" />
      </li>
    );
  if (kind === 'error')
    return (
      <li className="text-sm text-danger-600">
        <span className="sr-only">Error: </span>
        {body}
      </li>
    );
  const byAgent = message.author === 'agent';
  const name = byAgent
    ? (agent?.name ?? 'An agent')
    : message.author === 'system'
      ? 'duet-lite'
      : 'You';
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className={cn(
          'flex size-8 shrink-0 items-center justify-center text-sm font-medium',
          byAgent
            ? 'rounded-sm bg-ink-900 text-paper-0'
            : 'rounded-full border border-border bg-paper-1 text-strong',
        )}
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="font-medium text-strong">{name}</span>
          {byAgent && agent && (
            <span className="font-mono text-2xs text-muted">@{agent.handle}</span>
          )}
          {kind !== 'message' && (
            <span className="font-mono text-2xs tracking-caps text-muted uppercase">
              {kind === 'note' ? 'Note' : 'Wrap-up'}
            </span>
          )}
          <time dateTime={createdAt} className="font-mono text-2xs text-muted uppercase">
            {shortWhen(createdAt)}
          </time>
        </p>
        <div
          className={cn(
            'mt-1 text-sm text-body',
            kind === 'note' && 'rounded-md bg-sunk px-3 py-2 inset-shadow-press',
            kind === 'wrap-up' && 'rounded-md border border-border-strong px-3 py-2',
          )}
        >
          <Markdown>{body}</Markdown>
        </div>
        {children}
      </div>
    </li>
  );
}
