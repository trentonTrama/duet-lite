import type { Document } from '@duet-lite/contract/types';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { focusable } from '../../../components/ui/control.ts';
import { Button } from '../../../components/ui/index.ts';
import { ago, formatSize, showsText } from '../format.ts';
import {
  contentUrl,
  useArtifactContent,
  useArtifactList,
  type ArtifactOwner,
} from '../hooks/useArtifacts.ts';
import { ArtifactBody } from './ArtifactBody.tsx';
import { Notice } from './Notice.tsx';

export type ArtifactViewProps = {
  owner: ArtifactOwner;
  /** The artifact's name, as in today's `#/t/3/a/report.md`. */
  name: string;
  /** The address of the list, for "All artifacts". */
  listHref: string;
};

/** One artifact, shown as its kind of file should be. */
export function ArtifactView({ owner, name, listHref }: ArtifactViewProps) {
  const list = useArtifactList(owner);
  const document = list.data?.find((each) => each.name === name);
  const back = (
    <a
      href={listHref}
      className={`${focusable} inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-body hover:bg-sunk hover:text-strong`}
    >
      <ArrowLeft aria-hidden className="size-4" />
      All artifacts
    </a>
  );

  if (list.isPending) return <Notice busy>Loading the artifact…</Notice>;
  if (list.isError)
    return (
      <div className="flex flex-col gap-3">
        <div>{back}</div>
        <Notice
          action={
            <Button size="sm" onClick={() => void list.refetch()}>
              Try again
            </Button>
          }
        >
          Couldn’t load the artifact.
        </Notice>
      </div>
    );
  if (!document)
    return (
      <div className="flex flex-col gap-3">
        <div>{back}</div>
        <Notice>
          Artifact <code className="font-mono text-xs">{name}</code> not found.
        </Notice>
      </div>
    );
  return <Loaded key={document.id} document={document} back={back} />;
}

function Loaded({ document, back }: { document: Document; back: ReactNode }) {
  const content = useArtifactContent(document);
  const text = showsText(document);

  let body;
  if (text && content.isPending) body = <Notice busy>Loading…</Notice>;
  else if (text && content.isError)
    body = (
      <Notice
        action={
          <Button size="sm" onClick={() => void content.refetch()}>
            Try again
          </Button>
        }
      >
        Couldn’t read {document.name}.
      </Notice>
    );
  else body = <ArtifactBody document={document} content={content.data ?? ''} />;

  return (
    <section aria-label={document.name} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {back}
        <h2 className="min-w-0 truncate text-md font-semibold text-strong">{document.name}</h2>
        <span className="font-mono text-2xs tracking-caps text-muted uppercase">
          {formatSize(document.size)} · edited {ago(document.updatedAt)}
        </span>
        <span className="flex-1" />
        <a
          href={contentUrl(document)}
          target="_blank"
          rel="noopener noreferrer"
          className={`${focusable} inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-sm font-medium text-strong shadow-sm hover:border-border-strong hover:bg-paper-1`}
        >
          Raw
        </a>
      </div>
      {body}
    </section>
  );
}
