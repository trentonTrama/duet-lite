import type { Document } from '@duet-lite/contract/types';
import { contentUrl } from '../hooks/useArtifacts.ts';

// A path's parts are encoded one by one, so a name with a folder keeps its slashes.
const encodeName = (name: string) => name.split('/').map(encodeURIComponent).join('/');

/**
 * Where a document opens: a TODO's at its own address, as today, and a meeting's in its Artifacts
 * tab. A standalone conversation's has no page of its own yet, so the file itself opens in a new tab.
 */
export const opens = (document: Document) =>
  document.taskId !== null
    ? { href: `#/t/${String(document.taskId)}/a/${encodeName(document.name)}` }
    : document.meetingId !== null
      ? {
          href: `#/c/${String(document.meetingId)}?tab=artifacts&a=${encodeURIComponent(document.name)}`,
        }
      : { href: contentUrl(document), target: '_blank', rel: 'noreferrer' };

/** How a document chip looks. */
export const chip =
  'inline-flex max-w-full items-center gap-1 rounded-sm border border-border bg-paper-1 px-2 py-0.5 font-mono text-xs text-strong outline-none hover:border-border-strong focus-visible:ring-3 focus-visible:ring-focus';
