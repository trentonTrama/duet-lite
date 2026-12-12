import {
  listConversationDocuments,
  listMeetingDocuments,
  listTaskDocuments,
} from '@duet-lite/contract';
import {
  getDocumentContentOptions,
  listConversationDocumentsQueryKey,
  listMeetingDocumentsQueryKey,
  listTaskDocumentsQueryKey,
} from '@duet-lite/contract/react-query';
import type { Document } from '@duet-lite/contract/types';
import { useQuery, type QueryKey } from '@tanstack/react-query';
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
export function useArtifactList(owner: ArtifactOwner) {
  return useQuery(listOptions(owner));
}

/**
 * What a text artifact says. Always read as text: a `.json` file would otherwise come back parsed,
 * and a `.csv` one by whatever the client guesses.
 */
export function useArtifactContent(document: Document | undefined) {
  return useQuery({
    ...getDocumentContentOptions({
      path: { documentId: document?.id ?? 0 },
      parseAs: 'text',
    }),
    enabled: document !== undefined && showsText(document),
    // The answer is the file: say so to TypeScript, which only knows the Markdown example.
    select: (data: unknown) => (typeof data === 'string' ? data : ''),
  });
}

/** The file itself, for a frame, an image or a new tab. Needs no token: anyone local may read it. */
export const contentUrl = (document: Pick<Document, 'id'>) =>
  `/api/documents/${String(document.id)}/content`;
