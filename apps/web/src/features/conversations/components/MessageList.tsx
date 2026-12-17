import type { Approval, Message } from '@duet-lite/contract/types';
import { useEffect, useRef } from 'react';
import { Button } from '../../../components/ui/index.ts';
import {
  ArtifactChips,
  ThreadApproval,
  useApprovals,
  useWrittenByRun,
  type Written,
} from '../../artifacts/index.ts';
import { useAgentsById, useConversation, useMessages } from '../hooks/useThread.ts';
import { MessageItem } from './MessageItem.tsx';

// How close to the end counts as reading the latest, in px.
const nearEnd = 120;

/** Where the page scrolls: the layout's main, or the window outside it. */
const scroller = (from: HTMLElement | null) => from?.closest('main') ?? document.scrollingElement;

/** What people and agents write, as the API counts replies: not duet-lite's own status and errors. */
const isPost = ({ kind }: Message) => kind !== 'status' && kind !== 'error';

type Entry = { message: Message } | { approval: Approval };

/**
 * Messages and the approvals asked in them, oldest first. An approval goes where it was asked:
 * a run asks while it works, so before the message it then writes. A tie keeps the message first.
 */
function entries(messages: Message[], approvals: Approval[]): Entry[] {
  const all: Entry[] = [
    ...messages.map((message) => ({ message })),
    ...approvals.map((approval) => ({ approval })),
  ];
  const at = (entry: Entry) =>
    Date.parse('message' in entry ? entry.message.createdAt : entry.approval.createdAt);
  // Sorting is stable, so messages keep the API's order among themselves.
  return all.sort((a, b) => at(a) - at(b));
}

/** A run's documents go under the last message it wrote, by message id. */
function chipsByMessage(messages: Message[], byRun: Map<number, Written[]>) {
  const last = new Map<number, number>();
  for (const message of messages)
    if (message.runId !== null && byRun.has(message.runId)) last.set(message.runId, message.id);
  return new Map([...last].map(([runId, messageId]) => [messageId, byRun.get(runId) ?? []]));
}

/**
 * A conversation's messages, oldest first, with its approvals among them. It opens at the latest, and follows new ones only
 * while the user is reading the end, so a live update never pulls them away from older ones.
 */
export function MessageList({
  conversationId,
  follow = true,
  titleLevel = 2,
}: {
  conversationId: number;
  /** False where several threads share the page, so none of them moves it. */
  follow?: boolean;
  /** The heading level of each reply's title. */
  titleLevel?: 2 | 4 | 5;
}) {
  const messages = useMessages(conversationId);
  const approvals = useApprovals({ conversationId });
  const end = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  // Whether the user was reading the end before the latest change, kept up as they scroll.
  const atEnd = useRef(true);
  // A new approval is news too: a run stopped to ask for one.
  const count =
    messages.data === undefined ? undefined : messages.data.length + (approvals.data?.length ?? 0);
  const lastIsYours = messages.data?.at(-1)?.author === 'user';

  useEffect(() => {
    const box = scroller(end.current);
    if (!box) return;
    const onScroll = () => {
      atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < nearEnd;
    };
    const target = box === document.scrollingElement ? window : box;
    target.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      target.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    // Your own new message always shows, so you can see it went.
    if (!follow || count === undefined || (opened.current && !atEnd.current && !lastIsYours))
      return;
    opened.current = true;
    end.current?.scrollIntoView({ block: 'end' });
  }, [count, lastIsYours, follow]);

  return (
    <>
      <Messages
        conversationId={conversationId}
        messages={messages}
        approvals={approvals}
        titleLevel={titleLevel}
      />
      <div ref={end} />
    </>
  );
}

function Messages({
  conversationId,
  messages,
  approvals,
  titleLevel,
}: {
  conversationId: number;
  messages: ReturnType<typeof useMessages>;
  approvals: ReturnType<typeof useApprovals>;
  titleLevel: 2 | 4 | 5;
}) {
  const agents = useAgentsById();
  const conversation = useConversation(conversationId).data;
  const written = useWrittenByRun(conversation);
  if (messages.isPending) return <p className="text-sm text-muted">Loading messages…</p>;
  if (messages.isError)
    return (
      <div role="alert" className="flex items-center gap-3 text-sm text-danger-600">
        Couldn’t load the messages.
        <Button
          size="sm"
          onClick={() => {
            void messages.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  const list = entries(messages.data, approvals.data ?? []);
  const opening = messages.data.find(isPost)?.id;
  const chips = chipsByMessage(messages.data, written);
  // The Approvals panel still has them all; this says the thread may be missing some.
  const missing = approvals.isError && (
    <p className="flex items-center gap-3 text-sm text-muted">
      Couldn’t load this conversation’s approvals.
      <Button
        size="sm"
        onClick={() => {
          void approvals.refetch();
        }}
      >
        Load approvals
      </Button>
    </p>
  );
  if (list.length === 0)
    return (
      <>
        <p className="text-sm text-muted">No messages yet. Write the first one below.</p>
        {missing}
      </>
    );
  return (
    <>
      <ol aria-label="Messages" className="flex flex-col gap-5">
        {list.map((entry) =>
          'message' in entry ? (
            <MessageItem
              key={`message-${String(entry.message.id)}`}
              message={entry.message}
              titleLevel={titleLevel}
              opens={entry.message.id === opening ? (conversation?.title ?? null) : undefined}
              agent={entry.message.agentId === null ? undefined : agents.get(entry.message.agentId)}
            >
              {chips.has(entry.message.id) && (
                <ArtifactChips written={chips.get(entry.message.id) ?? []} />
              )}
            </MessageItem>
          ) : (
            <ThreadApproval
              key={`approval-${String(entry.approval.id)}`}
              approval={entry.approval}
            />
          ),
        )}
      </ol>
      {missing}
    </>
  );
}
