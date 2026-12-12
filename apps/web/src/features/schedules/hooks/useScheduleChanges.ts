import {
  createScheduleMutation,
  deleteScheduleMutation,
  getScheduleQueryKey,
  listSchedulesQueryKey,
  updateScheduleMutation,
} from '@duet-lite/contract/react-query';
import type { Schedule } from '@duet-lite/contract/types';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

// The server's live event refreshes these too; doing it here as well means the page is right at
// once, and right against the mock, which sends no events.
const refresh = (queryClient: QueryClient, schedule: Schedule) => {
  queryClient.setQueryData(getScheduleQueryKey({ path: { scheduleId: schedule.id } }), schedule);
  void queryClient.invalidateQueries({ queryKey: listSchedulesQueryKey() });
};

export function useCreateSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    ...createScheduleMutation(),
    onSuccess: (schedule) => {
      refresh(queryClient, schedule);
    },
  });
}

export function useUpdateSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateScheduleMutation(),
    onSuccess: (schedule) => {
      refresh(queryClient, schedule);
    },
  });
}

export function useDeleteSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    ...deleteScheduleMutation(),
    // The page that deleted it moves away; dropping its query first would show "not found".
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listSchedulesQueryKey() });
    },
  });
}
