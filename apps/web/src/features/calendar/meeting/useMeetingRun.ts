import { createMeetingRunMutation } from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../components/ui/index.ts';
import { refresh } from '../queries.ts';
import { problem } from '../useSync.ts';

/** Starts one of the meeting's runs, such as `prep`, and says so. */
export function useMeetingRun() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    ...createMeetingRunMutation(),
    onSuccess: async (_run, { body }) => {
      toast(
        body.kind === 'prep'
          ? 'Claude is preparing…'
          : body.kind === 'agenda'
            ? 'Claude is drafting the agenda…'
            : 'Claude is on it…',
      );
      await refresh(client, /meetings?$|runs?$/i);
    },
    onError: (error) => {
      toast(problem(error));
    },
  });
}
