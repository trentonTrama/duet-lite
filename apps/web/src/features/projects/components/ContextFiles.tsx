import { getContextFileOptions, listContextFilesOptions } from '@duet-lite/contract/react-query';
import type { ContextFile, Project } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Card,
  Dialog,
  LoadError,
  Loading,
  Markdown,
} from '../../../components/ui/index.ts';
import { isNotFound, retryUnlessNotFound } from '../../../lib/apiError.ts';
import { formatAgo, formatSize } from '../../../lib/format.ts';

// The API lists at most this many.
const MAX_FILES = 1000;

/** The project's context folder: what Claude can read on every TODO in it, as today's panel. */
export function ContextFiles({
  project,
  onSettings,
}: {
  project: Project;
  onSettings: () => void;
}) {
  if (!project.contextFolder)
    return (
      <Card variant="sunk" className="mt-6 text-sm text-body">
        No context folder.{' '}
        <Button variant="link" onClick={onSettings}>
          Add one
        </Button>{' '}
        to give Claude your notes, specs and past work on every TODO in {project.key}.
      </Card>
    );
  return <Folder project={project} folder={project.contextFolder} onSettings={onSettings} />;
}

function Folder({
  project,
  folder,
  onSettings,
}: {
  project: Project;
  folder: string;
  onSettings: () => void;
}) {
  const files = useQuery({
    ...listContextFilesOptions({ path: { projectId: project.id } }),
    retry: retryUnlessNotFound,
  });
  const [open, setOpen] = useState<ContextFile | null>(null);
  const heading = (
    <span className="inline-flex items-center gap-2 font-medium text-strong">
      <FolderOpen aria-hidden className="size-4" /> Context folder
    </span>
  );
  if (files.isPending)
    return (
      <Card variant="outlined" className="mt-6 text-sm">
        {heading}
        <Loading>Loading the files…</Loading>
      </Card>
    );
  if (files.isError)
    return (
      <Card variant="outlined" className="mt-6 text-sm">
        {heading} <code className="font-mono text-xs text-body">{folder}</code>
        {isNotFound(files.error) ? (
          <p role="alert" className="mt-2 text-danger-600">
            This folder doesn’t exist any more.{' '}
            <Button variant="link" onClick={onSettings}>
              Change it
            </Button>
          </p>
        ) : (
          <LoadError
            error={files.error}
            what="Couldn’t list the files."
            onRetry={() => void files.refetch()}
          />
        )}
      </Card>
    );
  const count = files.data.length;
  return (
    <Card variant="outlined" className="mt-6 text-sm">
      {/* Open while short, as today; a long list starts folded. */}
      <details open={count <= 12}>
        <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-focus">
          {heading}{' '}
          <span className="text-muted">
            {count}
            {count >= MAX_FILES ? '+' : ''} file{count === 1 ? '' : 's'} · Claude reads these on
            every TODO in {project.key}
          </span>
        </summary>
        <p className="mt-1 font-mono text-2xs text-muted">{folder}</p>
        {count === 0 ? (
          <p className="mt-3 text-muted">
            The folder is empty. Drop notes, specs or past work into it.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col">
            {files.data.map((file) => (
              <li key={file.path}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(file);
                  }}
                  className="flex w-full items-center gap-3 rounded-sm px-2 py-1.5 text-left outline-none hover:bg-paper-1 focus-visible:ring-3 focus-visible:ring-focus"
                >
                  <span className="min-w-0 flex-1 truncate text-strong">{file.path}</span>
                  <span className="font-mono text-2xs text-muted">{formatSize(file.size)}</span>
                  <span className="w-28 text-right text-xs text-muted">
                    {formatAgo(file.updatedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
      {open && (
        <FilePreview
          projectId={project.id}
          file={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Card>
  );
}

function FilePreview({
  projectId,
  file,
  onClose,
}: {
  projectId: number;
  file: ContextFile;
  onClose: () => void;
}) {
  const content = useQuery({
    ...getContextFileOptions({ path: { projectId, path: file.path } }),
    retry: retryUnlessNotFound,
  });
  const isMarkdown = /\.(md|markdown)$/i.test(file.path);
  return (
    <Dialog
      open
      size="lg"
      onOpenChange={onClose}
      title={file.path}
      description={`${formatSize(file.size)} · ${formatAgo(file.updatedAt)}`}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {content.isPending ? (
        <Loading>Loading the file…</Loading>
      ) : content.isError ? (
        <LoadError
          error={content.error}
          what="Couldn’t read the file."
          onRetry={() => void content.refetch()}
        />
      ) : content.data.text === null ? (
        <p className="text-sm text-muted">
          Not shown here: it isn’t text, or it’s over 1 MB ({formatSize(content.data.size)}).
        </p>
      ) : isMarkdown ? (
        <Markdown>{content.data.text}</Markdown>
      ) : (
        <pre className="overflow-x-auto rounded-md bg-paper-2 p-3 font-mono text-xs whitespace-pre-wrap text-body">
          {content.data.text}
        </pre>
      )}
    </Dialog>
  );
}
