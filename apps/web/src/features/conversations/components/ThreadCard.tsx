import type { Conversation } from '@duet-lite/contract/types';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { conversationUnreadLook } from '@duet-lite/design-system';
import { Badge, Button } from '../../../components/ui/index.ts';
import { ago } from '../../../lib/ago.ts';
import { cn } from '../../../lib/cn.ts';
import { replies, threadSummary } from '../../../lib/posts.ts';
import { useMarkRead } from '../hooks/useThread.ts';
import { ConversationThread } from './ConversationThread.tsx';

interface ThreadCardProps {
  /** Whether Claude answers in it: off for a TODO that has Claude off. */
  claude: boolean;
  conversation: Conversation;
  /** The heading level of its title. */
  level: 3 | 4;
  open: boolean;
  onOpen: (open: boolean) => void;
}

/**
 * One of a TODO's or a meeting's conversations, like a forum's thread. Closed: its title, how it opens, and how
 * many replies it has. Open: every post, and a box to reply in. Esc or Collapse folds it.
 */
export function ThreadCard({ claude, conversation, level, open, onOpen }: ThreadCardProps) {
  const { id, isUnread } = conversation;
  // Opening it marks it read, but it stays marked new while you're on the TODO, as today.
  const [hadNew, setHadNew] = useState(isUnread);
  if (isUnread && !hadNew) setHadNew(true);
  const { title, blurb } = threadSummary(conversation);
  const Title = open ? (`h${String(level)}` as 'h3' | 'h4') : 'span';
  const head = (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <Title
        className={cn(
          'm-0 min-w-0 truncate text-md text-strong',
          isUnread ? 'font-bold' : 'font-medium',
        )}
      >
        {title}
      </Title>
      {hadNew && <Badge tone={conversationUnreadLook.tone}>{conversationUnreadLook.label}</Badge>}
    </span>
  );
  const meta = (
    <span className="flex items-baseline gap-3 text-xs text-muted">
      <span className="font-medium text-strong">{replies(conversation.replyCount)}</span>
      <span>
        Last post{' '}
        <time dateTime={conversation.lastMessageAt}>{ago(conversation.lastMessageAt)}</time>
      </span>
      {conversation.activeRunId !== null && <span>Replying…</span>}
    </span>
  );

  if (!open)
    return (
      <li id={`thread-${String(id)}`}>
        <button
          type="button"
          aria-expanded={false}
          onClick={() => {
            onOpen(true);
          }}
          className="flex w-full flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3 text-left text-sm hover:border-border-strong"
        >
          {head}
          {blurb && <span className="line-clamp-2 text-body">{blurb}</span>}
          {meta}
        </button>
      </li>
    );

  return (
    <li id={`thread-${String(id)}`}>
      <OpenThread
        claude={claude}
        conversation={conversation}
        level={level}
        title={title}
        head={head}
        meta={meta}
        onCollapse={() => {
          onOpen(false);
        }}
      />
    </li>
  );
}

function OpenThread({
  claude,
  conversation,
  level,
  title,
  head,
  meta,
  onCollapse,
}: {
  claude: boolean;
  conversation: Conversation;
  level: 3 | 4;
  title: string;
  head: ReactNode;
  meta: ReactNode;
  onCollapse: () => void;
}) {
  useMarkRead(conversation.id, conversation.isUnread);
  // Esc folds it, unless something inside used it first, such as the list of agents to mention.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    onCollapse();
  };
  return (
    <section
      aria-label={title}
      onKeyDown={onKeyDown}
      className="rounded-lg border border-border-strong bg-paper-0 px-4 pt-3"
    >
      <div className="mb-4 flex items-start gap-3 text-sm">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {head}
          {meta}
        </div>
        <Button size="sm" variant="ghost" aria-expanded onClick={onCollapse}>
          Collapse
        </Button>
      </div>
      <ConversationThread
        conversationId={conversation.id}
        claude={claude}
        placeholder="Reply in this thread. Claude answers here…"
        sendLabel="Reply"
        primary={false}
        follow={false}
        titleLevel={level === 3 ? 4 : 5}
      />
    </section>
  );
}
