import { getMemoryOptions, listProjectsOptions } from '@duet-lite/contract/react-query';
import type { Memory } from '@duet-lite/contract/types';
import { memoryStateLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Check, Pin } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  LoadError,
  Loading,
  Markdown,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage, isNotFound, retryUnlessNotFound } from '../../../lib/apiError.ts';
import { formatAgo } from '../../../lib/format.ts';
import { useUpdateMemory } from '../hooks/useMemoryChanges.ts';
import { kindLabel } from '../kinds.ts';
import { MemoryForm } from './MemoryForm.tsx';
import { DeleteMemory } from './ReviewQueue.tsx';

const frame = 'mx-auto max-w-4xl px-8 py-6';
const link = 'text-link underline decoration-accent-300 underline-offset-2';

/** `#/mem/22`: a memory, as today's page, or its form while it's being edited (`?edit=true`). */
export function MemoryItemPage() {
  const { memoryId = '' } = useParams({ strict: false });
  const { edit } = useSearch({ strict: false });
  const id = Number(memoryId);
  const memory = useQuery({
    ...getMemoryOptions({ path: { memoryId: id } }),
    enabled: id > 0,
    retry: retryUnlessNotFound,
  });
  if (!(id > 0) || (memory.isError && isNotFound(memory.error)))
    return (
      <div className={frame}>
        <h1 className="text-2xl">Memory not found</h1>
        <p className="mt-2 text-sm text-body">
          It may have been deleted.{' '}
          <Link to="/mem" className={link}>
            Back to memory
          </Link>
        </p>
      </div>
    );
  if (memory.isPending)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Memory</h1>
        <Loading>Loading the memory…</Loading>
      </div>
    );
  if (!memory.data)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Memory</h1>
        <LoadError
          error={memory.error}
          what="Couldn’t load the memory."
          onRetry={() => void memory.refetch()}
        />
      </div>
    );
  // Edit from the review queue opens a fresh view in its form.
  return (
    <MemoryView
      key={`${String(id)}:${String(edit === true)}`}
      memory={memory.data}
      startEditing={edit === true}
    />
  );
}

function MemoryView({ memory, startEditing }: { memory: Memory; startEditing: boolean }) {
  const [editing, setEditing] = useState(startEditing);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const update = useUpdateMemory();
  const toast = useToast();
  const projects = useQuery({ ...listProjectsOptions(), enabled: memory.projectId !== null });
  const project = projects.data?.find(({ id }) => id === memory.projectId);
  const change = (body: Parameters<typeof update.mutate>[0]['body'], done?: string) => {
    update.mutate(
      { path: { memoryId: memory.id }, body },
      {
        onSuccess: () => {
          if (done) toast(done);
        },
        onError: (error) => {
          toast(apiErrorMessage(error, 'Couldn’t change it.'));
        },
      },
    );
  };
  const del = (
    <DeleteMemory
      memory={deleting ? memory : null}
      onDone={() => {
        setDeleting(false);
      }}
      onDeleted={() => void navigate({ to: '/mem' })}
    />
  );

  if (editing)
    return (
      <div className={frame}>
        <h1 className="mb-5 text-2xl">Edit memory</h1>
        <MemoryForm
          memory={memory}
          onDone={() => {
            setEditing(false);
            // Off the `?edit=true` address, so a reload or Back doesn't open the form again.
            if (startEditing)
              void navigate({
                to: '/mem/$memoryId',
                params: { memoryId: String(memory.id) },
                search: {},
                replace: true,
              });
          }}
        />
      </div>
    );

  const author =
    memory.author === 'claude' ? (
      <span>
        Saved by Claude
        {memory.taskId !== null && (
          <>
            {' from '}
            <Link to="/t/$taskId" params={{ taskId: String(memory.taskId) }} className={link}>
              #{memory.taskId}
            </Link>
          </>
        )}
      </span>
    ) : (
      <span>Added by you</span>
    );
  const buttons = {
    edit: () => {
      setEditing(true);
    },
    delete: () => {
      setDeleting(true);
    },
  };
  return (
    <div className={frame}>
      <h1 className="flex items-center gap-2 text-2xl">
        {/* Said in words below, so the heading is the title alone. */}
        {memory.isPinned && <Pin aria-hidden className="size-5 shrink-0 text-muted" />}
        {memory.title}
      </h1>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <span>{kindLabel[memory.kind]}</span>
        {memory.isPinned && <span>Pinned: always sent first</span>}
        <span>
          {memory.projectId === null
            ? 'All work'
            : `${project ? project.key : `Project ${String(memory.projectId)}`} only`}
        </span>
        {author}
        <span title={memory.updatedAt}>updated {formatAgo(memory.updatedAt)}</span>
        {memory.status === 'archived' && (
          <span className="flex items-center gap-2">
            <Badge tone={memoryStateLook.archived.tone}>{memoryStateLook.archived.label}</Badge>
            not sent to Claude
          </span>
        )}
      </p>
      {!memory.isReviewed && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-paper-1 px-4 py-3 text-sm text-body">
          <span className="flex-1">Claude saved or changed this. Is it right?</span>
          <Button
            variant="primary"
            size="sm"
            disabled={update.isPending}
            onClick={() => {
              change({ isReviewed: true }, 'Kept');
            }}
          >
            <Check aria-hidden /> Keep
          </Button>
          <Button size="sm" onClick={buttons.edit}>
            Edit
          </Button>
          <Button size="sm" onClick={buttons.delete}>
            Delete
          </Button>
        </div>
      )}
      {memory.body ? (
        <Markdown className="mt-4">{memory.body}</Markdown>
      ) : (
        <p className="mt-4 text-sm text-muted">Nothing written yet.</p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {/* While it's to review, Edit and Delete are in the banner above. */}
        {memory.isReviewed && <Button onClick={buttons.edit}>Edit</Button>}
        <Button
          variant="ghost"
          disabled={update.isPending}
          onClick={() => {
            change({ isPinned: !memory.isPinned }, memory.isPinned ? 'Unpinned' : 'Pinned');
          }}
        >
          {memory.isPinned ? 'Unpin' : 'Pin (always send first)'}
        </Button>
        <Button
          variant="ghost"
          disabled={update.isPending}
          onClick={() => {
            const archiving = memory.status === 'active';
            change(
              { status: archiving ? 'archived' : 'active' },
              archiving ? 'Archived: Claude stops getting it' : 'Restored',
            );
          }}
        >
          {memory.status === 'archived' ? 'Restore' : 'Archive'}
        </Button>
        {memory.isReviewed && (
          <Button variant="ghost" className="ml-auto" onClick={buttons.delete}>
            Delete
          </Button>
        )}
      </div>
      {del}
    </div>
  );
}
