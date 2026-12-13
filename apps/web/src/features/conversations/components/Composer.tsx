import type { Agent } from '@duet-lite/contract/types';
import { useAgentsById, useConversation, useSend } from '../hooks/useThread.ts';
import { MessageBox } from './MessageBox.tsx';

/** The box to write in, under a conversation: it sends there, and offers its agents to mention. */
export function Composer({
  conversationId,
  claude,
  placeholder,
  sendLabel,
  primary,
}: {
  conversationId: number;
  claude?: boolean;
  placeholder?: string;
  sendLabel?: string;
  primary?: boolean;
}) {
  const { send, isSending } = useSend(conversationId);
  return (
    <MessageBox
      send={send}
      isSending={isSending}
      mentionable={useMentionable(conversationId)}
      claude={claude}
      placeholder={placeholder}
      sendLabel={sendLabel}
      primary={primary}
      draftKey={`conversation:${String(conversationId)}`}
    />
  );
}

/** The agents in the conversation that answer, in its order. */
function useMentionable(conversationId: number): Agent[] {
  const agentIds = useConversation(conversationId).data?.agentIds ?? [];
  const agents = useAgentsById();
  return agentIds
    .map((agentId) => agents.get(agentId))
    .filter((agent): agent is Agent => agent?.isEnabled === true);
}
