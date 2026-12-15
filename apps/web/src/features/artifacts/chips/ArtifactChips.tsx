import { listConversationRunsOptions } from '@duet-lite/contract/react-query';
import type { Conversation, Document } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useArtifactList, type ArtifactOwner } from '../hooks/useArtifacts.ts';
import { chip, opens } from './chip.ts';

/** A document a run wrote, and whether the run made it or changed it. */
export type Written = { document: Document; change: 'new' | 'updated' };

const ownerOf = ({ id, taskId, meetingId }: Conversation): ArtifactOwner =>
  taskId !== null ? { taskId } : meetingId !== null ? { meetingId } : { conversationId: id };

/**
 * The documents each of a conversation's runs wrote, by run id, from `Run.changedDocumentIds`. A
 * document is new if it was made after the run started. One deleted since is left out. Runs and
 * documents are read again on their events, so this stays live.
 */
export function useWrittenByRun(conversation: Conversation | undefined): Map<number, Written[]> {
  const runs = useQuery({
    ...listConversationRunsOptions({ path: { conversationId: conversation?.id ?? 0 } }),
    enabled: conversation !== undefined,
  });
  const wrote = (runs.data ?? []).filter((run) => run.changedDocumentIds.length > 0);
  // Only read the documents when a run wrote some.
  const documents = useArtifactList(
    conversation ? ownerOf(conversation) : { conversationId: 0 },
    conversation !== undefined && wrote.length > 0,
  );
  const byId = new Map((documents.data ?? []).map((document) => [document.id, document]));
  const written = new Map<number, Written[]>();
  for (const run of wrote) {
    const started = Date.parse(run.startedAt ?? run.createdAt);
    const list = run.changedDocumentIds.flatMap((id) => {
      const document = byId.get(id);
      if (!document) return [];
      const change = Date.parse(document.createdAt) >= started ? 'new' : 'updated';
      return [{ document, change } as const];
    });
    if (list.length > 0) written.set(run.id, list);
  }
  return written;
}

/** The documents a reply's run wrote, as today's `report.md · new` chips under it. */
export function ArtifactChips({ written }: { written: Written[] }) {
  return (
    <ul aria-label="Documents written" className="mt-2 flex flex-wrap gap-1.5">
      {written.map(({ document, change }) => (
        <li key={document.id}>
          <a {...opens(document)} className={chip}>
            {document.name}
            <span className="text-muted">· {change}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
