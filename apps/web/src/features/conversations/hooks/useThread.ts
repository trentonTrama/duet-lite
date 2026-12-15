import {
  createMessageMutation,
  getConversationOptions,
  getConversationQueryKey,
  getMeetingQueryKey,
  getRunOptions,
  getTaskQueryKey,
  listAgentsOptions,
  listConversationMessagesOptions,
  listConversationMessagesQueryKey,
  listConversationsQueryKey,
  listMeetingConversationsQueryKey,
  listMeetingsQueryKey,
  listTaskConversationsQueryKey,
  listTasksQueryKey,
  updateConversationMutation,
  updateRunMutation,
} from '@duet-lite/contract/react-query';
import type { Agent, MessageCreate } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useToast } from '../../../components/ui/index.ts';

export const useConversation = (conversationId: number, enabled = true) =>
  useQuery({ ...getConversationOptions({ path: { conversationId } }), enabled });

export const useMessages = (conversationId: number) =>
  useQuery(listConversationMessagesOptions({ path: { conversationId } }));

/** Every agent, by id, to name who wrote each message. */
export function useAgentsById() {
  const agents = useQuery(listAgentsOptions());
  return new Map<number, Agent>((agents.data ?? []).map((agent) => [agent.id, agent]));
}

export const useRun = (runId: number | null) =>
  useQuery({ ...getRunOptions({ path: { runId: runId ?? 0 } }), enabled: runId !== null });

/** What's read again once the conversation changed: it, its messages, and the lists. */
function useRefresh(conversationId: number) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: getConversationQueryKey({ path: { conversationId } }),
      }),
      queryClient.invalidateQueries({
        queryKey: listConversationMessagesQueryKey({ path: { conversationId } }),
      }),
      queryClient.invalidateQueries({ queryKey: listConversationsQueryKey() }),
    ]);
}

/** Sends a message. The caller keeps what was typed until it's saved. */
export function useSend(conversationId: number) {
  const refresh = useRefresh(conversationId);
  const toast = useToast();
  const mutation = useMutation({
    ...createMessageMutation(),
    onSuccess: refresh,
    onError: () => {
      toast('Couldn’t send it. Your message is still there.');
    },
  });
  return {
    // A plain message is the API's default.
    send: (body: string, kind: MessageCreate['kind'] = 'message') =>
      mutation
        .mutateAsync({
          path: { conversationId },
          body: { body, ...(kind !== 'message' && { kind }) },
        })
        .then(
          () => true,
          () => false,
        ),
    isSending: mutation.isPending,
  };
}

/** Marks a conversation read once it's open, so the list's dot goes. */
export function useMarkRead(conversationId: number, isUnread: boolean | undefined) {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    ...updateConversationMutation(),
    onSuccess: (conversation) => {
      queryClient.setQueryData(getConversationQueryKey({ path: { conversationId } }), conversation);
      const { taskId, meetingId } = conversation;
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: listConversationsQueryKey() }),
        // A TODO's thread list and its unread count change with it.
        ...(taskId === null
          ? []
          : [
              queryClient.invalidateQueries({
                queryKey: listTaskConversationsQueryKey({ path: { taskId } }),
              }),
              queryClient.invalidateQueries({ queryKey: getTaskQueryKey({ path: { taskId } }) }),
              queryClient.invalidateQueries({ queryKey: listTasksQueryKey() }),
            ]),
        // And a meeting's.
        ...(meetingId === null
          ? []
          : [
              queryClient.invalidateQueries({
                queryKey: listMeetingConversationsQueryKey({ path: { meetingId } }),
              }),
              queryClient.invalidateQueries({
                queryKey: getMeetingQueryKey({ path: { meetingId } }),
              }),
              queryClient.invalidateQueries({ queryKey: listMeetingsQueryKey() }),
            ]),
      ]);
    },
  });
  useEffect(() => {
    if (isUnread) mutate({ path: { conversationId }, body: { isUnread: false } });
  }, [conversationId, isUnread, mutate]);
}

/** Stops the run that's answering. */
export function useStop(conversationId: number) {
  const refresh = useRefresh(conversationId);
  const toast = useToast();
  const mutation = useMutation({
    ...updateRunMutation(),
    onSuccess: refresh,
    onError: () => {
      toast('Couldn’t stop it. Try again.');
    },
  });
  return {
    stop: (runId: number) => {
      mutation.mutate({ path: { runId }, body: { status: 'stopped' } });
    },
    isStopping: mutation.isPending,
  };
}
