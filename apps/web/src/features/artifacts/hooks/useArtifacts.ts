import {
  createConversationDocument,
  createMeetingDocument,
  createTaskDocument,
  listConversationDocuments,
  listMeetingDocuments,
  listTaskDocuments,
} from '@duet-lite/contract';
import {
  deleteDocumentMutation,
  getDocumentContentOptions,
  listConversationDocumentsQueryKey,
  listMeetingDocumentsQueryKey,
  listTaskDocumentsQueryKey,
  updateDocumentMutation,
} from '@duet-lite/contract/react-query';
import type { Document, DocumentCreate } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { showsText } from '../format.ts';

/** What artifacts belong to: exactly one TODO, meeting or conversation, as a document does. */
export type ArtifactOwner = { taskId: number } | { meetingId: number } | { conversationId: number };

// One query whoever the owner is, keyed as the generated hooks key it, so live events find it.
function listOptions(owner: ArtifactOwner) {
  const queryFn = async ({ signal }: { signal: AbortSignal }): Promise<Document[]> => {
    const options = { signal, throwOnError: true } as const;
    const { data } =
      'taskId' in owner
        ? await listTaskDocuments({ ...options, path: owner })
        : 'meetingId' in owner
          ? await listMeetingDocuments({ ...options, path: owner })
          : await listConversationDocuments({ ...options, path: owner });
    return data;
  };
  const queryKey: QueryKey =
    'taskId' in owner
      ? listTaskDocumentsQueryKey({ path: owner })
      : 'meetingId' in owner
        ? listMeetingDocumentsQueryKey({ path: owner })
        : listConversationDocumentsQueryKey({ path: owner });
  return { queryKey, queryFn };
}

/** The owner's artifacts, newest first, as the API lists them. */
export function useArtifactList(owner: ArtifactOwner, enabled = true) {
  return useQuery({ ...listOptions(owner), enabled });
}

/**
 * What a text artifact says. Always read as text: a `.json` file would otherwise come back parsed,
 * and a `.csv` one by whatever the client guesses.
 */
export function useArtifactContent(document: Document | undefined, editing = false) {
  return useQuery({
    ...getDocumentContentOptions({
      path: { documentId: document?.id ?? 0 },
      parseAs: 'text',
    }),
    // HTML shows from its address, so its text is read only to edit it.
    enabled: document !== undefined && (showsText(document) || (editing && document.isText)),
    // The answer is the file: say so to TypeScript, which only knows the Markdown example.
    select: (data: unknown) => (typeof data === 'string' ? data : ''),
  });
}

/** The file itself, for a frame, an image or a new tab. Needs no token: anyone local may read it. */
export const contentUrl = (document: Pick<Document, 'id'>) =>
  `/api/documents/${String(document.id)}/content`;

/** Adds a text artifact where `owner` keeps them. */
export function useCreateArtifact(owner: ArtifactOwner) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: DocumentCreate) => {
      const options = { body, throwOnError: true } as const;
      const { data } =
        'taskId' in owner
          ? await createTaskDocument({ ...options, path: owner })
          : 'meetingId' in owner
            ? await createMeetingDocument({ ...options, path: owner })
            : await createConversationDocument({ ...options, path: owner });
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listOptions(owner).queryKey }),
  });
}

// Every answer that shows a document: its content, and the lists with its size and time.
const showsDocuments = ({ queryKey: [first] }: { queryKey: readonly unknown[] }) =>
  typeof first === 'object' &&
  first !== null &&
  '_id' in first &&
  /documents?$|documentcontent$/i.test(String(first._id));

/** Saves a text artifact, refusing if it changed since `lastSeenAt` (409). */
export function useSaveArtifact() {
  const queryClient = useQueryClient();
  return useMutation({
    ...updateDocumentMutation(),
    // After a refusal too: a 409 means a newer version is there to read.
    onSettled: () => queryClient.invalidateQueries({ predicate: showsDocuments }),
  });
}

export function useDeleteArtifact(owner: ArtifactOwner) {
  const queryClient = useQueryClient();
  return useMutation({
    ...deleteDocumentMutation(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listOptions(owner).queryKey }),
  });
}

/** The API's own words for what went wrong, else a plain one. */
export function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'error' in error) {
    const inner = error.error;
    if (typeof inner === 'object' && inner !== null && 'message' in inner) {
      return String(inner.message);
    }
  }
  return fallback;
}

/** 409: the file changed since the edit started. */
export const isConflict = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'error' in error &&
  typeof error.error === 'object' &&
  error.error !== null &&
  'code' in error.error &&
  error.error.code === 'conflict';
