import {
  createActionItemMutation,
  createAgendaMutation,
  createTaskMutation,
  listMeetingActionItemsOptions,
  updateActionItemMutation,
} from '@duet-lite/contract/react-query';
import type { ActionItemCreate, Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../../components/ui/index.ts';
import { refresh } from '../../queries.ts';
import { problem } from '../../useSync.ts';
import { useAgenda } from '../agenda/useAgenda.ts';

export const useActionItems = (meetingId: number) =>
  useQuery(listMeetingActionItemsOptions({ path: { meetingId } }));

/** The changes the page makes to action items. Each shows at once, and says why if it fails. */
export function useActionItemChanges(meeting: Meeting) {
  const client = useQueryClient();
  const toast = useToast();
  const { agenda } = useAgenda(meeting.id);
  const options = {
    // Action items, their agenda, and the tasks a new one may have made.
    onSuccess: () => refresh(client, /actionitems?$|agenda|tasks?$/i),
    onError: (error: unknown) => {
      toast(problem(error));
    },
  };
  const change = useMutation({ ...updateActionItemMutation(), ...options });
  const addItem = useMutation({ ...createActionItemMutation(), ...options });
  const addAgenda = useMutation({ ...createAgendaMutation(), ...options });
  const addTask = useMutation({ ...createTaskMutation(), ...options });
  return {
    change,
    pending: change.isPending || addItem.isPending || addAgenda.isPending || addTask.isPending,
    /** Action items belong to an agenda: a meeting without one gets an empty one first. */
    add: async (body: ActionItemCreate) => {
      const agendaId =
        agenda?.id ??
        (await addAgenda.mutateAsync({ path: { meetingId: meeting.id }, body: {} })).id;
      await addItem.mutateAsync({ path: { agendaId }, body });
    },
    /** A new TODO, in the meeting's project, that will get it done. */
    makeTask: async (actionItemId: number, title: string) => {
      const task = await addTask.mutateAsync({
        body: { title, projectId: meeting.projectId },
      });
      await change.mutateAsync({ path: { actionItemId }, body: { taskId: task.id } });
      toast(`Made TODO #${String(task.id)}`);
    },
  };
}
