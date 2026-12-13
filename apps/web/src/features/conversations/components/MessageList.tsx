import { useEffect, useRef } from 'react';
import { Button } from '../../../components/ui/index.ts';
import { useAgentsById, useMessages } from '../hooks/useThread.ts';
import { MessageItem } from './MessageItem.tsx';

// How close to the end counts as reading the latest, in px.
const nearEnd = 120;

/** Where the page scrolls: the layout's main, or the window outside it. */
const scroller = (from: HTMLElement | null) => from?.closest('main') ?? document.scrollingElement;

/**
 * A conversation's messages, oldest first. It opens at the latest, and follows new ones only
 * while the user is reading the end, so a live update never pulls them away from older ones.
 */
export function MessageList({
  conversationId,
  follow = true,
}: {
  conversationId: number;
  /** False where several threads share the page, so none of them moves it. */
  follow?: boolean;
}) {
  const messages = useMessages(conversationId);
  const end = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  // Whether the user was reading the end before the latest change, kept up as they scroll.
  const atEnd = useRef(true);
  const count = messages.data?.length;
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
      <Messages messages={messages} />
      <div ref={end} />
    </>
  );
}

function Messages({ messages }: { messages: ReturnType<typeof useMessages> }) {
  const agents = useAgentsById();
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
  if (messages.data.length === 0)
    return <p className="text-sm text-muted">No messages yet. Write the first one below.</p>;
  return (
    <ol aria-label="Messages" className="flex flex-col gap-5">
      {messages.data.map((message) => (
        <MessageItem
          key={message.id}
          message={message}
          agent={message.agentId === null ? undefined : agents.get(message.agentId)}
        />
      ))}
    </ol>
  );
}
