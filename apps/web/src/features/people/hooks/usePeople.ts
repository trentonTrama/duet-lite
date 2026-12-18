import {
  createPersonMutation,
  deletePersonMutation,
  getPersonQueryKey,
  updatePersonMutation,
} from '@duet-lite/contract/react-query';
import type { Person } from '@duet-lite/contract/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';

// The server's live events refresh these too; doing it here as well means the page is right at
// once, and right against the mock, which sends no events.
function useRefresh() {
  const queryClient = useQueryClient();
  return (person?: Person) => {
    if (person)
      queryClient.setQueryData(getPersonQueryKey({ path: { personId: person.id } }), person);
    for (const id of ['listPeople', 'listMeetingPeople'])
      void queryClient.invalidateQueries({ queryKey: [{ _id: id }] });
  };
}

export function useCreatePerson() {
  const refresh = useRefresh();
  return useMutation({ ...createPersonMutation(), onSuccess: refresh });
}

export function useUpdatePerson() {
  const refresh = useRefresh();
  return useMutation({ ...updatePersonMutation(), onSuccess: refresh });
}

export function useDeletePerson() {
  const refresh = useRefresh();
  // The page that deleted them moves away; fetching them again would only say "not found".
  return useMutation({
    ...deletePersonMutation(),
    onSuccess: () => {
      refresh();
    },
  });
}
