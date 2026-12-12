import {
  createConversationMutation,
  getConversationQueryKey,
  listAgentsOptions,
  listConversationsQueryKey,
  updateConversationMutation,
} from '@duet-lite/contract/react-query';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const useAgentList = () => useQuery(listAgentsOptions());

/** Starts a conversation that stands alone. */
export function useStartConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    ...createConversationMutation(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listConversationsQueryKey() }),
  });
}

/** Changes who's in a conversation: the list replaces what was there. */
export function useChangeAgents(conversationId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateConversationMutation(),
    onSuccess: (conversation) => {
      queryClient.setQueryData(getConversationQueryKey({ path: { conversationId } }), conversation);
    },
  });
}
