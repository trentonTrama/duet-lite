import { listConversationRunsOptions } from '@duet-lite/contract/react-query';
import type { Conversation, Document } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { contentUrl, useArtifactList, type ArtifactOwner } from '../hooks/useArtifacts.ts';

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

// A path's parts are encoded one by one, so a name with a folder keeps its slashes.
const encodeName = (name: string) => name.split('/').map(encodeURIComponent).join('/');

/**
 * Where a document opens: a TODO's at its own address, as today. A meeting's or a standalone
 * conversation's have no page of their own yet, so the file itself opens in a new tab.
 */
const opens = (document: Document) =>
  document.taskId !== null
    ? { href: `#/t/${String(document.taskId)}/a/${encodeName(document.name)}` }
    : { href: contentUrl(document), target: '_blank', rel: 'noreferrer' };

/** The documents a reply's run wrote, as today's `report.md · new` chips under it. */
export function ArtifactChips({ written }: { written: Written[] }) {
  return (
    <ul aria-label="Documents written" className="mt-2 flex flex-wrap gap-1.5">
      {written.map(({ document, change }) => (
        <li key={document.id}>
          <a
            {...opens(document)}
            className="inline-flex items-center gap-1 rounded-sm border border-border bg-paper-1 px-2 py-0.5 font-mono text-xs text-strong hover:border-border-strong"
          >
            {document.name}
            <span className="text-muted">· {change}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
