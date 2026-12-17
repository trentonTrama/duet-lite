import type { Conversation } from '@duet-lite/contract/types';
import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button, LoadError, Loading } from '../../../components/ui/index.ts';
import { plural } from '../../../lib/ago.ts';
import { ThreadCard } from './ThreadCard.tsx';

/**
 * A TODO's or a meeting's conversations, like a forum's threads: oldest first, each closed until you
 * open it, then the box that starts a new one. The newest opens by itself when it has news, and so
 * does the one a link points to. With `groups`, they're under a heading each, with a button to jump to it.
 */
export function Threads({
  id,
  title,
  conversations,
  linked,
  claude,
  groups,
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
  /** The headings to put them under, in order, and which one each goes under. Empty ones are left out. */
  groups?: { names: readonly string[]; of: (conversation: Conversation) => string };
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

  const list = (threads: Conversation[], name: string) => (
    <ol aria-label={name} className="flex flex-col gap-2">
      {threads.map((conversation) => (
        <ThreadCard
          key={conversation.id}
          claude={claude}
          conversation={conversation}
          level={groups ? 4 : 3}
          open={open.has(conversation.id)}
          onOpen={(on) => {
            toggle(conversation.id, on);
          }}
        />
      ))}
    </ol>
  );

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
      ) : groups ? (
        <Grouped
          groups={groups.names
            .map((name) => ({ name, threads: shown.filter((c) => groups.of(c) === name) }))
            .filter(({ threads }) => threads.length > 0)}
          list={list}
        />
      ) : (
        list(shown, 'Threads')
      )}
      <div className="mt-4">
        {newThread((id) => {
          toggle(id, true);
        })}
      </div>
    </section>
  );
}

/** The threads under their headings. With more than one, a row of buttons over them jumps to each. */
function Grouped({
  groups,
  list,
}: {
  groups: { name: string; threads: Conversation[] }[];
  list: (threads: Conversation[], name: string) => ReactNode;
}) {
  const id = useId();
  const jump = (index: number) => {
    const heading = document.getElementById(`${id}-${String(index)}`);
    heading?.scrollIntoView({ block: 'start' });
    // Where the keyboard and a screen reader go on from.
    heading?.focus({ preventScroll: true });
  };
  return (
    <>
      {groups.length > 1 && (
        <nav aria-label="Jump to" className="mb-4 flex flex-wrap gap-2">
          {groups.map(({ name, threads }, index) => (
            <Button
              key={name}
              size="sm"
              onClick={() => {
                jump(index);
              }}
            >
              {name}
              <span className="font-mono text-2xs text-muted">{threads.length}</span>
            </Button>
          ))}
        </nav>
      )}
      <div className="flex flex-col gap-6">
        {groups.map(({ name, threads }, index) => (
          <div key={name}>
            <h3
              id={`${id}-${String(index)}`}
              tabIndex={-1}
              className="mt-0 mb-2 scroll-mt-4 text-sm font-medium text-strong outline-none"
            >
              {name}
            </h3>
            {list(threads, name)}
          </div>
        ))}
      </div>
    </>
  );
}

// The API lists the latest first; today's thread reads down, oldest first. Archived ones stay out,
// unless a link points to one.
const sortThreads = (all: Conversation[], linked: number | undefined) =>
  all
    .filter((c) => !c.isArchived || c.id === linked)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
