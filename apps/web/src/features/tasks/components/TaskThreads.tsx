import {
  createTaskConversationMutation,
  getTaskQueryKey,
  listTaskConversationsOptions,
  listTaskConversationsQueryKey,
} from '@duet-lite/contract/react-query';
import type { Conversation, Task } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Button, LoadError, Loading, useToast } from '../../../components/ui/index.ts';
import { MessageBox, type MessageKind } from '../../conversations/index.ts';
import { plural } from '../ago.ts';
import { ThreadCard } from './ThreadCard.tsx';

/**
 * Today's Thread: a TODO's conversations, oldest first, each collapsed until you open it, then
 * the box that starts a new one. The newest opens by itself when it has news, and so does the one
 * a `#/t/12/c/5` link points to.
 */
export function TaskThreads({ task }: { task: Task }) {
  const path = { taskId: task.id };
  const conversations = useQuery(listTaskConversationsOptions({ path }));
  const { conversationId } = useParams({ strict: false });
  const linked = Number(conversationId);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  // Which link and which first answer the open set was last set from.
  const [seen, setSeen] = useState<{ link?: string; loaded: boolean }>({ loaded: false });
  const shown = sortThreads(conversations.data ?? [], linked);

  // Adjusted while rendering, so the newest thread never shows closed for a moment first.
  if (conversations.data && (!seen.loaded || seen.link !== conversationId)) {
    const next = new Set(open);
    const newest = shown.at(-1);
    if (!seen.loaded && newest?.isUnread) next.add(newest.id);
    if (conversationId !== undefined && Number.isInteger(linked)) next.add(linked);
    setSeen({ link: conversationId, loaded: true });
    setOpen(next);
  }

  // A link to a thread scrolls to it once it's on the page.
  const ready = conversations.data !== undefined;
  useEffect(() => {
    if (ready && Number.isInteger(linked))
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
    <section aria-labelledby="task-thread" className="mt-6">
      <div className="mb-3 flex items-center gap-3">
        <h2 id="task-thread" className="m-0 text-md font-medium text-strong">
          Thread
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
              task={task}
              conversation={conversation}
              open={open.has(conversation.id)}
              onOpen={(on) => {
                toggle(conversation.id, on);
              }}
            />
          ))}
        </ol>
      )}
      <NewThread
        task={task}
        onStarted={(id) => {
          toggle(id, true);
        }}
      />
    </section>
  );
}

/** The box at the bottom: it starts a new thread, which Claude answers in. */
function NewThread({ task, onStarted }: { task: Task; onStarted: (id: number) => void }) {
  const path = { taskId: task.id };
  const client = useQueryClient();
  const toast = useToast();
  const start = useMutation({
    ...createTaskConversationMutation(),
    onSuccess: (conversation) => {
      onStarted(conversation.id);
      return Promise.all([
        client.invalidateQueries({ queryKey: listTaskConversationsQueryKey({ path }) }),
        client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) }),
      ]);
    },
    onError: () => {
      toast('Couldn’t start the thread. Your message is still there.');
    },
  });
  const send = (body: string, kind: MessageKind) =>
    start.mutateAsync({ path, body: { body, ...(kind !== 'message' && { kind }) } }).then(
      () => true,
      () => false,
    );
  return (
    <div className="mt-4">
      <MessageBox
        send={send}
        isSending={start.isPending}
        label="New thread"
        claude={task.isClaudeEnabled}
        placeholder="Start a new thread with Claude…"
      />
    </div>
  );
}

// The API lists the latest first; today's thread reads down, oldest first. Archived ones stay out,
// unless a link points to one.
const sortThreads = (all: Conversation[], linked: number) =>
  all
    .filter((c) => !c.isArchived || c.id === linked)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
