import {
  listConversationApprovals,
  listMeetingApprovals,
  listRunApprovals,
  listTaskApprovals,
} from '@duet-lite/contract';
import {
  listConversationApprovalsQueryKey,
  listMeetingApprovalsQueryKey,
  listRunApprovalsQueryKey,
  listTaskApprovalsQueryKey,
  updateApprovalMutation,
} from '@duet-lite/contract/react-query';
import type { Approval } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { ArtifactOwner } from '../hooks/useArtifacts.ts';

/** Whose approvals: a TODO's, a meeting's, a conversation's, or one run's. */
export type ApprovalOwner = ArtifactOwner | { runId: number };

/** The owner's approvals, in the API's order. */
export function useApprovals(owner: ApprovalOwner) {
  const queryKey: QueryKey =
    'taskId' in owner
      ? listTaskApprovalsQueryKey({ path: owner })
      : 'meetingId' in owner
        ? listMeetingApprovalsQueryKey({ path: owner })
        : 'conversationId' in owner
          ? listConversationApprovalsQueryKey({ path: owner })
          : listRunApprovalsQueryKey({ path: owner });
  return useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<Approval[]> => {
      const options = { signal, throwOnError: true } as const;
      const { data } =
        'taskId' in owner
          ? await listTaskApprovals({ ...options, path: owner })
          : 'meetingId' in owner
            ? await listMeetingApprovals({ ...options, path: owner })
            : 'conversationId' in owner
              ? await listConversationApprovals({ ...options, path: owner })
              : await listRunApprovals({ ...options, path: owner });
      return data;
    },
  });
}

// Every answer that shows an approval, or counts them, as a TODO does.
const showsApprovals = ({ queryKey: [first] }: { queryKey: readonly unknown[] }) =>
  typeof first === 'object' &&
  first !== null &&
  '_id' in first &&
  /(approvals?|tasks?)$/i.test(String(first._id));

/**
 * The user's decision on one exact call. Only the app can make it: the API takes it with the
 * app's token, never a run's.
 */
export function useDecide() {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateApprovalMutation(),
    // After a refusal too: a 409 means someone else decided first, so show what's there now.
    onSettled: () => queryClient.invalidateQueries({ predicate: showsApprovals }),
  });
}

/** `slack · send_message` from `mcp__slack__send_message`, as today's panel names a tool. */
export const toolName = (tool: string) => tool.replace(/^mcp__/, '').replace(/__/g, ' · ');
