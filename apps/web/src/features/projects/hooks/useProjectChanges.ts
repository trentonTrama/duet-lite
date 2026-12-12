import {
  getProjectQueryKey,
  listProjectsQueryKey,
  updateProjectMutation,
} from '@duet-lite/contract/react-query';
import type { Project } from '@duet-lite/contract/types';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

// The server's live event refreshes these too; doing it here as well means the page is right at
// once, and right against the mock, which sends no events.
const refresh = (queryClient: QueryClient, project: Project) => {
  queryClient.setQueryData(getProjectQueryKey({ path: { projectId: project.id } }), project);
  void queryClient.invalidateQueries({ queryKey: listProjectsQueryKey() });
};

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateProjectMutation(),
    onSuccess: (project) => {
      refresh(queryClient, project);
    },
  });
}
