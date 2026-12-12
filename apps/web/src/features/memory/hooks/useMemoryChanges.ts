import {
  createMemoryMutation,
  deleteMemoryMutation,
  getMemoryQueryKey,
  getSettingsQueryKey,
  updateMemoryMutation,
  updateSettingsMutation,
} from '@duet-lite/contract/react-query';
import type { Memory } from '@duet-lite/contract/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

// The server's live events refresh these too; doing it here as well means the page is right at
// once, and right against the mock, which sends no events. The preview changes with any of them.
function useRefresh() {
  const queryClient = useQueryClient();
  return (memory?: Memory | null) => {
    // The page shows the saved copy at once, rather than the old one until it's fetched again.
    if (memory)
      queryClient.setQueryData(getMemoryQueryKey({ path: { memoryId: memory.id } }), memory);
    for (const id of ['listMemories', 'listProjectMemories', 'getMemoryPreview'])
      void queryClient.invalidateQueries({ queryKey: [{ _id: id }] });
  };
}

export function useCreateMemory() {
  const refresh = useRefresh();
  return useMutation({
    ...createMemoryMutation(),
    onSuccess: (memory) => {
      refresh(memory);
    },
  });
}

export function useUpdateMemory() {
  const refresh = useRefresh();
  return useMutation({
    ...updateMemoryMutation(),
    onSuccess: (memory) => {
      refresh(memory);
    },
  });
}

export function useDeleteMemory() {
  const refresh = useRefresh();
  // The page that deleted it moves away; fetching it again would only say "not found".
  return useMutation({
    ...deleteMemoryMutation(),
    onSuccess: () => {
      refresh();
    },
  });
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
