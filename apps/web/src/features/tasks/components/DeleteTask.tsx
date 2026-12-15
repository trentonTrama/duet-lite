import {
  deleteTaskMutation,
  getTaskQueryKey,
  listTasksOptions,
} from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Button, Dialog, useToast } from '../../../components/ui/index.ts';
import { plural } from '../../../lib/ago.ts';
import { errorMessage, refreshTaskLists } from '../hooks/useTaskUpdate.ts';

interface DeleteTaskProps {
  task: Task;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Asks before deleting, saying what happens to a running Claude and to its sub-TODOs, as today. */
export function DeleteTask({ task, open, onOpenChange }: DeleteTaskProps) {
  const client = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const kids = useQuery({
    ...listTasksOptions(),
    select: (tasks) => tasks.filter((other) => other.parentId === task.id).length,
  }).data;
  const remove = useMutation({
    ...deleteTaskMutation(),
    onSuccess: () => {
      onOpenChange(false);
      toast(`Deleted #${task.id}`);
      void navigate({ to: '/' });
      client.removeQueries({ queryKey: getTaskQueryKey({ path: { taskId: task.id } }) });
      void refreshTaskLists(client);
    },
    onError: (error) => {
      toast(errorMessage(error, `Couldn’t delete #${task.id}. Try again.`));
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete #${task.id} “${task.title}”?`}
      footer={
        <>
          <Button
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate({ path: { taskId: task.id } });
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 text-sm text-body">
        {task.activeRunId !== null && (
          <p className="m-0">Claude is working on it and will be stopped.</p>
        )}
        {kids ? (
          <p className="m-0">
            {kids === 1
              ? 'Its sub-TODO stays and becomes a top-level TODO.'
              : `Its ${plural(kids, 'sub-TODO')} stay and become top-level TODOs.`}
          </p>
        ) : null}
        <p className="m-0">Its conversations, plan, questions and artifacts go with it.</p>
      </div>
    </Dialog>
  );
}
