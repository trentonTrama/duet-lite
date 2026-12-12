import {
  createConversation,
  createMeetingConversation,
  createTaskConversation,
  listConversations,
  listMeetingConversations,
  listTaskConversations,
} from '@duet-lite/contract';
import {
  listConversationsQueryKey,
  listMeetingConversationsQueryKey,
  listTaskConversationsQueryKey,
} from '@duet-lite/contract/react-query';
import type { Conversation, ConversationTag, Document } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

/** Where a comment is: a passage, a section (its heading), or the whole document (neither). */
export type CommentTarget = { section: string | null; quote: string | null };

// A comment on a TODO's or a meeting's document is one of its conversations; on a standalone
// conversation's, a conversation of its own, as only TODOs and meetings own conversations.
function threadsQuery(document: Document) {
  const { taskId, meetingId } = document;
  const queryKey: QueryKey =
    taskId !== null
      ? listTaskConversationsQueryKey({ path: { taskId } })
      : meetingId !== null
        ? listMeetingConversationsQueryKey({ path: { meetingId } })
        : listConversationsQueryKey();
  const queryFn = async ({ signal }: { signal: AbortSignal }): Promise<Conversation[]> => {
    const options = { signal, throwOnError: true } as const;
    const { data } =
      taskId !== null
        ? await listTaskConversations({ ...options, path: { taskId } })
        : meetingId !== null
          ? await listMeetingConversations({ ...options, path: { meetingId } })
          : await listConversations(options);
    return data;
  };
  return { queryKey, queryFn };
}

/** The tag that says a conversation is about this document, if it is. */
export const documentTag = (conversation: Conversation, document: Document) =>
  conversation.tags.find(
    (tag): tag is ConversationTag => tag.resource === 'document' && tag.resourceId === document.id,
  );

/** The conversations about this document: its comment threads, latest first as the API lists them. */
export function useDocComments(document: Document) {
  return useQuery({
    ...threadsQuery(document),
    select: (conversations) =>
      conversations.filter((conversation) => documentTag(conversation, document) !== undefined),
  });
}

/** Starts a comment thread: a conversation tagged with the document, and where in it. */
export function useAddComment(document: Document) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ target, body }: { target: CommentTarget; body: string }) => {
      const tags = [{ resource: 'document' as const, resourceId: document.id, ...target }];
      const options = { body: { tags, body }, throwOnError: true } as const;
      const { taskId, meetingId } = document;
      const { data } =
        taskId !== null
          ? await createTaskConversation({ ...options, path: { taskId } })
          : meetingId !== null
            ? await createMeetingConversation({ ...options, path: { meetingId } })
            : await createConversation(options);
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: threadsQuery(document).queryKey }),
  });
}

/** Where a thread opens: under its TODO, as today's `#/t/12/c/…`, or on its own. */
export const threadHref = (conversation: Conversation) =>
  conversation.taskId !== null
    ? `#/t/${String(conversation.taskId)}/c/${String(conversation.id)}`
    : `#/conversations/${String(conversation.id)}`;
