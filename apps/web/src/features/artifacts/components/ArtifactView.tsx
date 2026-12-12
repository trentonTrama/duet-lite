import type { Document } from '@duet-lite/contract/types';
import { ArrowLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { focusable } from '../../../components/ui/control.ts';
import { Button, Dialog, useToast } from '../../../components/ui/index.ts';
import { ago, formatSize, showsText } from '../format.ts';
import {
  contentUrl,
  errorMessage,
  useArtifactContent,
  useArtifactList,
  useDeleteArtifact,
  type ArtifactOwner,
} from '../hooks/useArtifacts.ts';
import { CommentableDocument } from '../comments/CommentableDocument.tsx';
import { ArtifactBody } from './ArtifactBody.tsx';
import { ArtifactEditor } from './ArtifactEditor.tsx';
import { Notice } from './Notice.tsx';

export type ArtifactViewProps = {
  owner: ArtifactOwner;
  /** The artifact's name, as in today's `#/t/3/a/report.md`. */
  name: string;
  /** The address of the list, for "All artifacts" and after deleting. */
  listHref: string;
  /** Whether it's open in the editor, as a file just made is. */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
};

/** One artifact: shown as its kind of file should be, edited, or deleted. */
export function ArtifactView({
  owner,
  name,
  listHref,
  editing,
  onEditingChange,
}: ArtifactViewProps) {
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
  return (
    <Loaded
      key={document.id}
      owner={owner}
      document={document}
      back={back}
      listHref={listHref}
      editing={editing && document.isText}
      onEditingChange={onEditingChange}
    />
  );
}

function Loaded({
  owner,
  document,
  back,
  listHref,
  editing,
  onEditingChange,
}: Omit<ArtifactViewProps, 'name'> & { document: Document; back: ReactNode }) {
  const content = useArtifactContent(document, editing);
  const [deleting, setDeleting] = useState(false);
  const remove = useDeleteArtifact(owner);
  const toast = useToast();
  const text = showsText(document) || editing;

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
  else if (editing)
    body = (
      <ArtifactEditor
        document={document}
        saved={content.data ?? ''}
        onDone={() => {
          onEditingChange(false);
        }}
      />
    );
  // Text is shown with its comments; HTML, images and other files as they are.
  else if (showsText(document))
    body = <CommentableDocument document={document} content={content.data ?? ''} />;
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
        {!editing && (
          <>
            {document.isText && (
              <Button
                size="sm"
                // The editor starts from the file's text, so it waits for it, where it's read.
                disabled={showsText(document) && !content.isSuccess}
                onClick={() => {
                  onEditingChange(true);
                }}
              >
                Edit
              </Button>
            )}
            <a
              href={contentUrl(document)}
              target="_blank"
              rel="noopener noreferrer"
              className={`${focusable} inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-sm font-medium text-strong shadow-sm hover:border-border-strong hover:bg-paper-1`}
            >
              Raw
            </a>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDeleting(true);
              }}
            >
              Delete
            </Button>
          </>
        )}
      </div>
      {body}
      <Dialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${document.name}?`}
        description="It moves to the trash."
        footer={
          <>
            <Button
              onClick={() => {
                setDeleting(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(
                  { path: { documentId: document.id } },
                  {
                    onSuccess: () => {
                      setDeleting(false);
                      toast(`Deleted ${document.name}`);
                      window.location.hash = listHref;
                    },
                    onError: (error) => {
                      toast(errorMessage(error, 'Couldn’t delete it.'));
                    },
                  },
                );
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </section>
  );
}
