import {
  createScheduleRunMutation,
  getScheduleQueryKey,
  listScheduleRunsQueryKey,
  listScheduleTasksQueryKey,
} from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';

/** Run now: starts a run, then reads the schedule, its runs and its TODOs again. */
export function useRunSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    ...createScheduleRunMutation(),
    // The server's live events do this too; doing it here keeps the page right against the mock.
    onSuccess: (_, { path }) => {
      for (const queryKey of [
        getScheduleQueryKey({ path }),
        listScheduleRunsQueryKey({ path }),
        listScheduleTasksQueryKey({ path }),
      ])
        void queryClient.invalidateQueries({ queryKey });
    },
  });
}
