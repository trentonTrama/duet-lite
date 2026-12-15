import { useParams } from '@tanstack/react-router';
import { Button } from '../../../components/ui/index.ts';
import { Page } from '../../../app/Page.tsx';
import { threadSummary } from '../../../lib/posts.ts';
import { useAgentsById, useConversation, useMarkRead } from '../hooks/useThread.ts';
import { isNotFound } from '../lib/errors.ts';
import { ChangeAgents } from './ChangeAgents.tsx';
import { ConversationTasks } from './ConversationTasks.tsx';
import { ConversationThread } from './ConversationThread.tsx';
import { Tags } from './Tags.tsx';

/** `#/conversations/5`: one conversation, who's in it, and its thread. */
export function ConversationPage() {
  const { conversationId } = useParams({ from: '/conversations/$conversationId' });
  const id = Number(conversationId);
  const valid = Number.isInteger(id);
  const conversation = useConversation(id, valid);
  const agents = useAgentsById();
  useMarkRead(id, conversation.data?.isUnread);

  if (!valid) return <Gone />;
  if (conversation.isPending)
    return (
      <Page title="Conversation">
        <p className="mt-2 text-sm text-muted">Loading the conversation…</p>
      </Page>
    );
  if (conversation.isError) {
    if (isNotFound(conversation.error)) return <Gone />;
    return (
      <Page title="Conversation">
        <div role="alert" className="mt-2 flex items-center gap-3 text-sm text-danger-600">
          Couldn’t load the conversation.
          <Button
            size="sm"
            onClick={() => {
              void conversation.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </Page>
    );
  }
  const handles = conversation.data.agentIds
    .map((agentId) => agents.get(agentId))
    .filter((agent) => agent !== undefined)
    .map((agent) => `@${agent.handle}`);
  return (
    <Page title={threadSummary(conversation.data).title}>
      <div className="mt-1 mb-3 flex items-center gap-3">
        <p className="font-mono text-2xs text-muted">
          <span className="sr-only">With </span>
          {['You', ...handles].join(' · ')}
        </p>
        <ChangeAgents conversation={conversation.data} />
      </div>
      <Tags conversation={conversation.data} />
      <ConversationTasks conversationId={id} />
      <ConversationThread conversationId={id} />
    </Page>
  );
}

function Gone() {
  return (
    <Page title="Conversation">
      <p role="alert" className="mt-2 text-sm text-danger-600">
        This conversation isn’t here any more.
      </p>
    </Page>
  );
}
