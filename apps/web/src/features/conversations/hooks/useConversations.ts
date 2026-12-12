import {
  listConversationsOptions,
  listConversationsQueryKey,
  updateConversationMutation,
} from '@duet-lite/contract/react-query';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../components/ui/index.ts';

/** The conversations in the main list, or the archived ones, latest message first. */
export function useConversations(isArchived: boolean) {
  return useQuery(listConversationsOptions({ query: { isArchived } }));
}

/**
 * Archives a conversation, or brings it back to the main list. Both lists are read again, so it
 * moves from one to the other without waiting for the live event.
 */
export function useArchive(onDone?: () => void) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    ...updateConversationMutation(),
    onSuccess: async (conversation) => {
      toast(conversation.isArchived ? 'Conversation archived' : 'Moved back to the list');
      await queryClient.invalidateQueries({ queryKey: listConversationsQueryKey() });
      onDone?.();
    },
    onError: () => {
      toast('Couldn’t change it. Try again.');
    },
  });
  return (conversationId: number, isArchived: boolean) => {
    mutation.mutate({ path: { conversationId }, body: { isArchived } });
  };
}
