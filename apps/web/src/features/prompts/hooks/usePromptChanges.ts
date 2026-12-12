import {
  createPromptMutation,
  deletePromptMutation,
  listPromptsQueryKey,
  updatePromptMutation,
} from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';

// The server's live event refreshes the list too; doing it here as well means it's right at once,
// and right against the mock, which sends no events.
function useRefresh() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: listPromptsQueryKey() });
}

export function useCreatePrompt() {
  return useMutation({ ...createPromptMutation(), onSuccess: useRefresh() });
}

export function useUpdatePrompt() {
  return useMutation({ ...updatePromptMutation(), onSuccess: useRefresh() });
}

export function useDeletePrompt() {
  return useMutation({ ...deletePromptMutation(), onSuccess: useRefresh() });
}
