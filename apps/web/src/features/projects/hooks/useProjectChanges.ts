import {
  createProjectMutation,
  deleteProjectMutation,
  getProjectQueryKey,
  listContextFilesQueryKey,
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
  void queryClient.invalidateQueries({
    queryKey: listContextFilesQueryKey({ path: { projectId: project.id } }),
  });
};

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    ...createProjectMutation(),
    onSuccess: (project) => {
      refresh(queryClient, project);
    },
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateProjectMutation(),
    onSuccess: (project) => {
      refresh(queryClient, project);
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    ...deleteProjectMutation(),
    // The page that deleted it moves away; dropping its query first would show "not found".
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listProjectsQueryKey() });
    },
  });
}
