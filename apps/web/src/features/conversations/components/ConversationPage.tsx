import { useParams } from '@tanstack/react-router';
import { Button } from '../../../components/ui/index.ts';
import { Page } from '../../../app/Page.tsx';
import { useAgentsById, useConversation, useMarkRead } from '../hooks/useThread.ts';
import { isNotFound } from '../lib/errors.ts';
import { conversationTitle } from '../lib/title.ts';
import { ConversationThread } from './ConversationThread.tsx';

/** `#/conversations/5`: one conversation, who's in it, and its thread. */
export function ConversationPage() {
  const { conversationId } = useParams({ from: '/conversations/$conversationId' });
  const id = Number(conversationId);
  const conversation = useConversation(id);
  const agents = useAgentsById();
  useMarkRead(id, conversation.data?.isUnread);

  if (conversation.isPending)
    return (
      <Page title="Conversation">
        <p className="mt-2 text-sm text-muted">Loading the conversation…</p>
      </Page>
    );
  if (conversation.isError) {
    const gone = isNotFound(conversation.error);
    return (
      <Page title="Conversation">
        <div role="alert" className="mt-2 flex items-center gap-3 text-sm text-danger-600">
          {gone ? 'This conversation isn’t here any more.' : 'Couldn’t load the conversation.'}
          {!gone && (
            <Button
              size="sm"
              onClick={() => {
                void conversation.refetch();
              }}
            >
              Try again
            </Button>
          )}
        </div>
      </Page>
    );
  }
  const handles = conversation.data.agentIds
    .map((agentId) => agents.get(agentId))
    .filter((agent) => agent !== undefined)
    .map((agent) => `@${agent.handle}`);
  return (
    <Page title={conversationTitle(conversation.data)}>
      <p className="mt-1 mb-6 font-mono text-2xs text-muted">
        <span className="sr-only">With </span>
        {['You', ...handles].join(' · ')}
      </p>
      <ConversationThread conversationId={id} />
    </Page>
  );
}
