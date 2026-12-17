import { useConversation } from '../hooks/useThread.ts';
import { ActiveRun } from './ActiveRun.tsx';
import { Composer } from './Composer.tsx';
import { MessageList } from './MessageList.tsx';

/**
 * A conversation's messages, the agent answering, and the box to write in, without a header,
 * so a TODO's or a meeting's page can show one of theirs too.
 */
export function ConversationThread({
  conversationId,
  follow,
  titleLevel,
  ...box
}: {
  conversationId: number;
  /** For a TODO's: offer "Ask Claude", or only take notes when Claude is off for it. */
  claude?: boolean;
  placeholder?: string;
  sendLabel?: string;
  primary?: boolean;
  /** False where several threads share the page, so a new message doesn't move it. */
  follow?: boolean;
  /** The heading level of each reply's title: one below the thread's own. */
  titleLevel?: 2 | 4 | 5;
}) {
  // The page above usually has it already, so this is read from the cache.
  const activeRunId = useConversation(conversationId).data?.activeRunId ?? null;
  // Keyed, so moving to another conversation starts its scroll and its draft afresh.
  return (
    <div key={conversationId} className="flex flex-col gap-4">
      <MessageList conversationId={conversationId} follow={follow} titleLevel={titleLevel} />
      <div className="sticky bottom-0 flex flex-col gap-2 bg-paper-0 pt-2 pb-4">
        {activeRunId !== null && <ActiveRun conversationId={conversationId} runId={activeRunId} />}
        <Composer conversationId={conversationId} {...box} />
      </div>
    </div>
  );
}
