import { FileText } from 'lucide-react';
import { cn } from '../../../lib/cn.ts';
import { useArtifactList } from '../hooks/useArtifacts.ts';
import { chip, opens } from './chip.ts';

// Enough for what a plan usually makes; a TODO with more keeps its page short.
const most = 6;

/**
 * A TODO's documents as chips that open them, newest first, so what Claude made is a click away
 * wherever the TODO shows. Nothing while there are none. Lessons learned have their own panel.
 */
export function TaskDocumentChips({ taskId, className }: { taskId: number; className?: string }) {
  const documents = useArtifactList({ taskId });
  const list = (documents.data ?? []).filter(({ kind }) => kind !== 'lessons');
  if (list.length === 0) return null;
  const more = list.length - most;
  return (
    // A group, not a list: inside an action item's row it would read as more action items.
    <div
      role="group"
      aria-label={`Documents of TODO #${String(taskId)}`}
      className={cn('flex flex-wrap items-center gap-1.5', className)}
    >
      {list.slice(0, most).map((document) => (
        <a key={document.id} {...opens(document)} title={`Open ${document.name}`} className={chip}>
          <FileText aria-hidden className="size-3 shrink-0 text-muted" />
          <span className="truncate">{document.name}</span>
        </a>
      ))}
      {more > 0 && (
        <a href={`#/t/${String(taskId)}/artifacts`} className={chip}>
          +{more} more
        </a>
      )}
    </div>
  );
}
