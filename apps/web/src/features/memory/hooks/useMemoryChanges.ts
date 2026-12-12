import {
  createMemoryMutation,
  deleteMemoryMutation,
  getSettingsQueryKey,
  updateMemoryMutation,
  updateSettingsMutation,
} from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';

// The server's live events refresh these too; doing it here as well means the page is right at
// once, and right against the mock, which sends no events. The preview changes with any of them.
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const id of ['listMemories', 'listProjectMemories', 'getMemory', 'getMemoryPreview'])
      void queryClient.invalidateQueries({ queryKey: [{ _id: id }] });
  };
}

export function useCreateMemory() {
  return useMutation({ ...createMemoryMutation(), onSuccess: useRefresh() });
}

export function useUpdateMemory() {
  return useMutation({ ...updateMemoryMutation(), onSuccess: useRefresh() });
}

export function useDeleteMemory() {
  return useMutation({ ...deleteMemoryMutation(), onSuccess: useRefresh() });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateSettingsMutation(),
    onSuccess: (settings) => {
      queryClient.setQueryData(getSettingsQueryKey(), settings);
      void queryClient.invalidateQueries({ queryKey: [{ _id: 'getMemoryPreview' }] });
    },
  });
}
