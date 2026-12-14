import { documentKindLabel } from '@duet-lite/design-system';
import type { Document } from '@duet-lite/contract/types';
import { Braces, File, FileCode, FileImage, FileText, Sheet, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { ago, artifactType, formatSize, type ArtifactType } from '../format.ts';
import { useArtifactList, type ArtifactOwner } from '../hooks/useArtifacts.ts';
import { NewArtifactDialog } from './NewArtifactDialog.tsx';
import { Notice } from './Notice.tsx';

const icons: Record<ArtifactType, LucideIcon> = {
  markdown: FileText,
  text: FileText,
  csv: Sheet,
  tsv: Sheet,
  json: Braces,
  html: FileCode,
  image: FileImage,
  pdf: FileText,
  binary: File,
};

export type ArtifactListProps = {
  owner: ArtifactOwner;
  /** The address that opens an artifact. */
  href: (name: string) => string;
  /** Opens an artifact just made, to be written in. */
  onCreated: (name: string) => void;
  /** New artifact as a plain button, where the page's main action is another one. */
  quiet?: boolean;
};

/** The owner's artifacts, newest first, with New artifact. */
export function ArtifactList({ owner, href, onCreated, quiet = false }: ArtifactListProps) {
  const list = useArtifactList(owner);
  const [creating, setCreating] = useState(false);
  const documents = list.data ?? [];

  return (
    <section aria-label="Artifacts" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <p className="text-sm text-muted">Files Claude or you made here.</p>
        <span className="flex-1" />
        <Button
          variant={quiet ? 'secondary' : 'primary'}
          size="sm"
          onClick={() => {
            setCreating(true);
          }}
        >
          New artifact
        </Button>
      </div>
      {list.isPending ? (
        <Notice busy>Loading artifacts…</Notice>
      ) : list.isError ? (
        <Notice
          action={
            <Button size="sm" onClick={() => void list.refetch()}>
              Try again
            </Button>
          }
        >
          Couldn’t load the artifacts.
        </Notice>
      ) : documents.length === 0 ? (
        <Notice>
          No artifacts yet. Ask Claude to “organize this into a Markdown file”, or create one
          yourself.
        </Notice>
      ) : (
        <ul className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-card shadow-sm">
          {documents.map((document) => (
            <Row key={document.id} document={document} href={href(document.name)} />
          ))}
        </ul>
      )}
      <NewArtifactDialog
        open={creating}
        onOpenChange={setCreating}
        owner={owner}
        existing={documents.map((document) => document.name)}
        onOpen={(name, isNew) => {
          setCreating(false);
          if (isNew) onCreated(name);
          else window.location.hash = href(name);
        }}
      />
    </section>
  );
}

function Row({ document, href }: { document: Document; href: string }) {
  const Icon = icons[artifactType(document)];
  return (
    <li>
      <a
        href={href}
        className="flex items-center gap-3 px-4 py-2.5 text-strong outline-none hover:bg-paper-1 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate text-sm">{document.name}</span>
        {document.kind !== 'artifact' && <Badge>{documentKindLabel[document.kind]}</Badge>}
        <span className="font-mono text-2xs tracking-caps text-muted uppercase">
          {formatSize(document.size)}
        </span>
        <span className="w-20 text-right font-mono text-2xs tracking-caps text-muted uppercase">
          {ago(document.updatedAt)}
        </span>
      </a>
    </li>
  );
}
