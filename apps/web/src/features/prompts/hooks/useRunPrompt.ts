import { createTaskMutation, createTaskRunMutation } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useToast } from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';

/**
 * Where a prompt runs: on the open TODO, or as a new TODO, in a project if one is open. `replace`
 * opens the new TODO in place of the current address, so Back doesn't return to a page that runs it.
 */
export type RunPlace = { taskId?: number; projectId?: number; replace?: boolean };

/**
 * Runs a prompt as today's actions do. A new-TODO prompt makes a TODO from it, with the answer to
 * its question as the description, which Claude names it from, and opens it. A TODO prompt posts
 * into the TODO's thread, with the answer added.
 */
export function useRunPrompt() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  // The server's live events refresh these too; against the mock nothing else would.
  const refresh = (...ids: string[]) => {
    for (const id of ids) void queryClient.invalidateQueries({ queryKey: [{ _id: id }] });
  };
  const fail = (error: unknown) => {
    toast(apiErrorMessage(error, 'Couldn’t run it.'));
  };
  const newTask = useMutation({ ...createTaskMutation(), onError: fail });
  const onTask = useMutation({ ...createTaskRunMutation(), onError: fail });
  const run = (prompt: Prompt, answer: string, { taskId, projectId, replace }: RunPlace) => {
    const details = answer.trim();
    if (prompt.place === 'new-task')
      newTask.mutate(
        {
          body: {
            promptId: prompt.id,
            ...(details ? { description: details } : {}),
            ...(projectId === undefined ? {} : { projectId }),
          },
        },
        {
          onSuccess: (task) => {
            refresh('listTasks', 'listProjectTasks');
            toast(`${prompt.title} → new TODO #${task.id}`);
            void navigate({ to: '/t/$taskId', params: { taskId: String(task.id) }, replace });
          },
        },
      );
    else if (taskId !== undefined)
      onTask.mutate(
        {
          path: { taskId },
          body: { kind: 'prompt', promptId: prompt.id, instructions: details || null },
        },
        {
          onSuccess: () => {
            refresh('getTask', 'listTaskRuns');
            toast(`${prompt.title} → sent to Claude`);
          },
        },
      );
  };
  return {
    run,
    isPending: newTask.isPending || onTask.isPending,
    isError: newTask.isError || onTask.isError,
  };
}
