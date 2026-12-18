import {
  getConversationQueryKey,
  getMeetingOptions,
  getPersonOptions,
  getProjectOptions,
  getTaskOptions,
  listMeetingsOptions,
  listPeopleOptions,
  listProjectsOptions,
  listTasksOptions,
  listConversationsQueryKey,
  updateConversationMutation,
} from '@duet-lite/contract/react-query';
import type { ConversationTag } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../components/ui/index.ts';
import { isNotFound } from '../lib/errors.ts';

// What a tag points at may be gone: asking again won't bring it back.
const retry = (count: number, error: unknown) => !isNotFound(error) && count < 3;

/** The kinds a tag can be added for here: the rest are tagged from their own pages. */
export type Taggable = 'task' | 'meeting' | 'project' | 'person';

/** The name of what a tag points at, for the kinds that have one, once it's loaded. */
export function useTagName({ resource, resourceId }: ConversationTag): string | undefined {
  const task = useQuery({
    ...getTaskOptions({ path: { taskId: resourceId } }),
    enabled: resource === 'task',
    retry,
  });
  const meeting = useQuery({
    ...getMeetingOptions({ path: { meetingId: resourceId } }),
    enabled: resource === 'meeting',
    retry,
  });
  const project = useQuery({
    ...getProjectOptions({ path: { projectId: resourceId } }),
    enabled: resource === 'project',
    retry,
  });
  const person = useQuery({
    ...getPersonOptions({ path: { personId: resourceId } }),
    enabled: resource === 'person',
    retry,
  });
  if (resource === 'task') return task.data?.title;
  if (resource === 'meeting') return meeting.data?.title;
  if (resource === 'project') return project.data?.title;
  if (resource === 'person') return person.data?.name;
  return undefined;
}

/** What can be tagged, of one kind, as `{ id, name }`, for a picker. */
export function useTaggable(kind: Taggable) {
  const tasks = useQuery({ ...listTasksOptions(), enabled: kind === 'task' });
  const meetings = useQuery({ ...listMeetingsOptions(), enabled: kind === 'meeting' });
  const projects = useQuery({ ...listProjectsOptions(), enabled: kind === 'project' });
  const people = useQuery({ ...listPeopleOptions(), enabled: kind === 'person' });
  if (kind === 'person') {
    return {
      isPending: people.isPending,
      isError: people.isError,
      items: (people.data ?? []).map(({ id, name }) => ({ id, name })),
    };
  }
  const query = kind === 'task' ? tasks : kind === 'meeting' ? meetings : projects;
  return {
    isPending: query.isPending,
    isError: query.isError,
    items: (query.data ?? []).map(({ id, title }) => ({ id, name: title })),
  };
}

/** Saves a conversation's tags: the list replaces what was there. */
export function useSaveTags(conversationId: number) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    ...updateConversationMutation(),
    onSuccess: async (conversation) => {
      queryClient.setQueryData(getConversationQueryKey({ path: { conversationId } }), conversation);
      await queryClient.invalidateQueries({ queryKey: listConversationsQueryKey() });
    },
  });
  return {
    save: (tags: ConversationTag[], onDone?: () => void) => {
      mutation.mutate(
        {
          path: { conversationId },
          // Sent as they were, so a passage in a document keeps its heading and quote.
          body: {
            tags: tags.map(({ resource, resourceId, section, quote }) => ({
              resource,
              resourceId,
              section,
              quote,
            })),
          },
        },
        {
          onSuccess: onDone,
          onError: () => {
            toast('Couldn’t change the tags. Try again.');
          },
        },
      );
    },
    isSaving: mutation.isPending,
  };
}
