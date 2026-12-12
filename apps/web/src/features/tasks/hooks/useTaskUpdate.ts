import { getTaskQueryKey, updateTaskMutation } from '@duet-lite/contract/react-query';
import type { TaskUpdate } from '@duet-lite/contract/types';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useToast } from '../../../components/ui/index.ts';

/** What the API said went wrong, which its spec says is safe to show, or a plain fallback. */
export function errorMessage(error: unknown, fallback: string): string {
  const message = (error as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === 'string' && message ? message : fallback;
}

/**
 * Reads again every list of TODOs (`listTasks`, `listSubtasks`, `listProjectTasks`…), since a change
 * to one may move it in or out of any of them.
 */
export function refreshTaskLists(client: QueryClient) {
  return client.invalidateQueries({
    predicate: ({ queryKey: [first] }) =>
      typeof first === 'object' &&
      first !== null &&
      '_id' in first &&
      typeof first._id === 'string' &&
      /^list\w*tasks$/i.test(first._id),
  });
}

/**
 * Changes some of a TODO's fields. The answer goes straight into the TODO's cache, and the lists
 * that show it are read again, without waiting for the live event. A failure says so in a toast.
 */
export function useTaskUpdate(taskId: number) {
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    ...updateTaskMutation(),
    onSuccess: (task) => {
      client.setQueryData(getTaskQueryKey({ path: { taskId } }), task);
      void refreshTaskLists(client);
    },
    onError: (error, { body }) => {
      // Marking it read happens by itself, on every visit: a failure there isn't worth a toast.
      if (Object.keys(body).join() === 'isUnread' && body.isUnread === false) return;
      toast(errorMessage(error, 'Couldn’t save the TODO. Try again.'));
    },
  });
  return {
    ...mutation,
    update: (body: TaskUpdate, options?: { onSuccess?: () => void }) => {
      mutation.mutate({ path: { taskId }, body }, options);
    },
  };
}
