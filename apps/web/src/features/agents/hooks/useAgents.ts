import {
  createAgentMutation,
  deleteAgentMutation,
  listAgentsOptions,
  listAgentsQueryKey,
  updateAgentMutation,
} from '@duet-lite/contract/react-query';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const useAgents = () => useQuery(listAgentsOptions());

// After any change, the list is read again: a conversation shows agents from it too.
function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: listAgentsQueryKey() });
}

export function useAddAgent() {
  return useMutation({ ...createAgentMutation(), onSuccess: useRefresh() });
}

export function useChangeAgent() {
  return useMutation({ ...updateAgentMutation(), onSuccess: useRefresh() });
}

export function useDeleteAgent() {
  return useMutation({ ...deleteAgentMutation(), onSuccess: useRefresh() });
}

/** The API's error code, when there is one: `conflict` for a taken handle or an agent that can't go. */
export const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'error' in error
    ? (error as { error: { code?: string } }).error.code
    : undefined;
