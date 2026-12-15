import type { Conversation } from '@duet-lite/contract/types';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { conversationUnreadLook } from '@duet-lite/design-system';
import { Badge, Button } from '../../../components/ui/index.ts';
import { ago } from '../../../lib/ago.ts';
import { cn } from '../../../lib/cn.ts';
import { useMarkRead } from '../hooks/useThread.ts';
import { ConversationThread } from './ConversationThread.tsx';

interface ThreadCardProps {
  /** Whether Claude answers in it: off for a TODO that has Claude off. */
  claude: boolean;
  conversation: Conversation;
  open: boolean;
  onOpen: (open: boolean) => void;
}

/**
 * One of a TODO's or a meeting's conversations, as today's thread: collapsed, its title and latest message;
 * open, every message and a box to reply in. Esc or Collapse folds it.
 */
export function ThreadCard({ claude, conversation, open, onOpen }: ThreadCardProps) {
  const { id, isUnread } = conversation;
  // Opening it marks it read, but it stays marked new while you're on the TODO, as today.
  const [hadNew, setHadNew] = useState(isUnread);
  if (isUnread && !hadNew) setHadNew(true);
  const title = conversation.title ?? 'New thread';
  const replying = conversation.activeRunId !== null;
  const head = (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className={cn('truncate text-strong', isUnread ? 'font-bold' : 'font-medium')}>
        {title}
      </span>
      {hadNew && <Badge tone={conversationUnreadLook.tone}>{conversationUnreadLook.label}</Badge>}
      <time dateTime={conversation.lastMessageAt} className="font-mono text-2xs text-muted">
        {ago(conversation.lastMessageAt)}
      </time>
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
          {conversation.snippet && (
            <span className="line-clamp-2 text-body">{conversation.snippet}</span>
          )}
          <span className="text-xs text-muted">{replying ? 'Replying…' : 'Reply'}</span>
        </button>
      </li>
    );

  return (
    <li id={`thread-${String(id)}`}>
      <OpenThread
        claude={claude}
        conversation={conversation}
        head={head}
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
  head,
  onCollapse,
}: {
  claude: boolean;
  conversation: Conversation;
  head: ReactNode;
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
      aria-label={conversation.title ?? 'New thread'}
      onKeyDown={onKeyDown}
      className="rounded-lg border border-border-strong bg-paper-0 px-4 pt-3"
    >
      <div className="mb-3 flex items-center gap-3 text-sm">
        {head}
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
      />
    </section>
  );
}
