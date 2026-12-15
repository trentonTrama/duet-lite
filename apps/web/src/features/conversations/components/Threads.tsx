import type { Conversation } from '@duet-lite/contract/types';
import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, LoadError, Loading } from '../../../components/ui/index.ts';
import { plural } from '../../../lib/ago.ts';
import { ThreadCard } from './ThreadCard.tsx';

/**
 * A TODO's or a meeting's conversations, like a forum's threads: oldest first, each closed until you
 * open it, then the box that starts a new one. The newest opens by itself when it has news, and so
 * does the one a link points to.
 */
export function Threads({
  id,
  title,
  conversations,
  linked,
  claude,
  newThread,
}: {
  /** The heading's id. */
  id: string;
  title: string;
  conversations: UseQueryResult<Conversation[], unknown>;
  /** The conversation the address points to, if it does. */
  linked: number | undefined;
  /** Whether Claude answers in them. */
  claude: boolean;
  /** The box under them. It says which conversation it started, so that one opens. */
  newThread: (onStarted: (id: number) => void) => ReactNode;
}) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  // Which link and which first answer the open set was last set from.
  const [seen, setSeen] = useState<{ link?: number; loaded: boolean }>({ loaded: false });
  const shown = sortThreads(conversations.data ?? [], linked);

  // Adjusted while rendering, so the newest thread never shows closed for a moment first.
  if (conversations.data && (!seen.loaded || seen.link !== linked)) {
    const next = new Set(open);
    const newest = shown.at(-1);
    if (!seen.loaded && newest?.isUnread) next.add(newest.id);
    if (linked !== undefined) next.add(linked);
    setSeen({ ...(linked !== undefined && { link: linked }), loaded: true });
    setOpen(next);
  }

  // A link to a thread scrolls to it once it's on the page.
  const ready = shown.some((c) => c.id === linked);
  useEffect(() => {
    if (ready)
      document.getElementById(`thread-${String(linked)}`)?.scrollIntoView({ block: 'start' });
  }, [ready, linked]);

  const toggle = (id: number, on: boolean) => {
    setOpen((now) => {
      const next = new Set(now);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex items-center gap-3">
        <h2 id={id} className="m-0 text-md font-medium text-strong">
          {title}
        </h2>
        {shown.length > 1 && (
          <>
            <span className="flex-1 text-xs text-muted">
              {plural(shown.length, 'thread')} · click one to open it and reply
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(new Set(shown.map((c) => c.id)));
              }}
            >
              Expand all
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(new Set());
              }}
            >
              Collapse all
            </Button>
          </>
        )}
      </div>
      {conversations.isPending ? (
        <Loading>Loading the thread…</Loading>
      ) : conversations.isError ? (
        <LoadError
          error={conversations.error}
          what="the thread"
          onRetry={() => void conversations.refetch()}
        />
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted">No messages yet. Start a thread.</p>
      ) : (
        <ol aria-label="Threads" className="flex flex-col gap-2">
          {shown.map((conversation) => (
            <ThreadCard
              key={conversation.id}
              claude={claude}
              conversation={conversation}
              open={open.has(conversation.id)}
              onOpen={(on) => {
                toggle(conversation.id, on);
              }}
            />
          ))}
        </ol>
      )}
      <div className="mt-4">
        {newThread((id) => {
          toggle(id, true);
        })}
      </div>
    </section>
  );
}

// The API lists the latest first; today's thread reads down, oldest first. Archived ones stay out,
// unless a link points to one.
const sortThreads = (all: Conversation[], linked: number | undefined) =>
  all
    .filter((c) => !c.isArchived || c.id === linked)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
