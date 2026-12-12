import {
  createAgendaItemMutation,
  deleteAgendaItemMutation,
  listAgendaAgendaItemsOptions,
  listMeetingAgendasOptions,
  updateAgendaItemMutation,
  updateAgendaMutation,
} from '@duet-lite/contract/react-query';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../../components/ui/index.ts';
import { refresh } from '../../queries.ts';
import { problem } from '../../useSync.ts';

/** The meeting's agenda, if it has one (a list of one or none), and its items in order. */
export function useAgenda(meetingId: number) {
  const agendas = useQuery(listMeetingAgendasOptions({ path: { meetingId } }));
  const agenda = agendas.data?.[0];
  const items = useQuery({
    ...listAgendaAgendaItemsOptions({ path: { agendaId: agenda?.id ?? 0 } }),
    enabled: agenda !== undefined,
  });
  return { agendas, agenda, items };
}

/** The changes the page makes to an agenda. Each shows at once, and says why if it fails. */
export function useAgendaChanges() {
  const client = useQueryClient();
  const toast = useToast();
  const options = {
    // Every agenda and item list: what changed may be any of them.
    onSuccess: () => refresh(client, /agenda/i),
    onError: (error: unknown) => {
      toast(problem(error));
    },
  };
  return {
    goal: useMutation({ ...updateAgendaMutation(), ...options }),
    add: useMutation({ ...createAgendaItemMutation(), ...options }),
    change: useMutation({ ...updateAgendaItemMutation(), ...options }),
    remove: useMutation({ ...deleteAgendaItemMutation(), ...options }),
  };
}
