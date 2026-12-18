import type { Agent, Message } from '@duet-lite/contract/types';
import type { ReactNode } from 'react';
import { Markdown } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { titledPost } from '../../../lib/posts.ts';
import { shortWhen } from '../lib/time.ts';

/** Headings in a post's text go below its title, or in its place, so the page's outline skips no level. */
const headings = (titleLevel: 2 | 4 | 5, hasTitle: boolean) =>
  (hasTitle ? titleLevel + 1 : titleLevel) as 2 | 3 | 4 | 5 | 6;

/**
 * One post, in the design system's thread pattern. A reply has its title over it; the opening post has the
 * thread's. An agent's has a square ink avatar and its
 * handle in mono, the user's a round paper one. A note sits in a well, a wrap-up in an outlined
 * box; duet-lite's own status is a mono line between rules, and an error a danger line.
 */
export function MessageItem({
  message,
  agent,
  titleLevel,
  opens,
  cost,
  children,
}: {
  message: Message;
  agent: Agent | undefined;
  titleLevel: 2 | 4 | 5;
  /** For the post that opens the thread: the thread's title, which is over it already. */
  opens?: string | null;
  /** Beside when it was written: what the run that wrote it cost. */
  cost?: ReactNode;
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
  const isReply = opens === undefined;
  const post = isReply ? titledPost(message) : { title: message.title, body };
  const hasTitle = Boolean(post.title) && post.title !== opens;
  const Title = `h${String(titleLevel)}` as 'h2' | 'h4' | 'h5';
  return (
    <li className={cn('flex gap-3', isReply && 'border-t border-border pt-5')}>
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
          {cost}
        </p>
        {hasTitle && (
          <Title className="mt-1 mb-0 text-md font-medium tracking-snug text-strong">
            {post.title}
          </Title>
        )}
        {post.body && (
          <div
            className={cn(
              'mt-1 text-sm text-body',
              kind === 'note' && 'rounded-md bg-sunk px-3 py-2 inset-shadow-press',
              kind === 'wrap-up' && 'rounded-md border border-border-strong px-3 py-2',
            )}
          >
            <Markdown headingStart={headings(titleLevel, hasTitle)}>{post.body}</Markdown>
          </div>
        )}
        {children}
      </div>
    </li>
  );
}
