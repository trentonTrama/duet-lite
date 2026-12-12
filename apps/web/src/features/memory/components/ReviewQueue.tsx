import type { Memory } from '@duet-lite/contract/types';
import { Link } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { Button, buttonVariants, Dialog, useToast } from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDeleteMemory, useUpdateMemory } from '../hooks/useMemoryChanges.ts';
import { kindLabel } from '../kinds.ts';

/**
 * To review, as today: what Claude saved or changed and no one has looked at, each with Keep,
 * Edit and Delete, and Keep all for the lot.
 */
export function ReviewQueue({ memories }: { memories: Memory[] }) {
  const update = useUpdateMemory();
  const toast = useToast();
  const [deleting, setDeleting] = useState<Memory | null>(null);
  const keep = (memory: Memory) =>
    update.mutateAsync({ path: { memoryId: memory.id }, body: { isReviewed: true } });
  const [keepingAll, setKeepingAll] = useState(false);
  const keepAll = () => {
    setKeepingAll(true);
    // One call each: the API reviews one memory at a time.
    void Promise.allSettled(memories.map(keep)).then((results) => {
      setKeepingAll(false);
      const failed = results.filter(({ status }) => status === 'rejected').length;
      toast(
        failed === 0
          ? 'Kept them all'
          : `Couldn’t keep ${String(failed)} of ${String(results.length)}. Try again.`,
      );
    });
  };
  if (memories.length === 0) return null;
  return (
    <section aria-labelledby="to-review" className="mt-4">
      <div className="flex items-center gap-3">
        <h3 id="to-review" className="font-medium text-strong">
          To review
        </h3>
        <span className="text-sm text-muted">{memories.length} saved by Claude</span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={keepingAll}
          onClick={keepAll}
        >
          Keep all
        </Button>
      </div>
      <ul aria-label="To review" className="mt-2 flex flex-col divide-y divide-border-subtle">
        {memories.map((memory) => (
          <li key={memory.id} className="flex flex-wrap items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1 text-sm">
              <Link
                to="/mem/$memoryId"
                params={{ memoryId: String(memory.id) }}
                className="font-medium text-strong outline-none hover:underline focus-visible:ring-3 focus-visible:ring-focus"
              >
                {memory.title}
              </Link>{' '}
              <span className="text-muted">
                {kindLabel[memory.kind]}
                {memory.taskId !== null && (
                  <>
                    {' · from '}
                    <Link
                      to="/t/$taskId"
                      params={{ taskId: String(memory.taskId) }}
                      className="text-link underline decoration-accent-300 underline-offset-2"
                    >
                      #{memory.taskId}
                    </Link>
                  </>
                )}
              </span>
              <span className="mt-0.5 line-clamp-2 block text-muted">{memory.body}</span>
            </div>
            <span className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                title="Looks right"
                disabled={keepingAll}
                onClick={() => {
                  keep(memory).catch((error: unknown) => {
                    toast(apiErrorMessage(error, 'Couldn’t keep it.'));
                  });
                }}
              >
                <Check aria-hidden /> Keep
              </Button>
              <Link
                to="/mem/$memoryId"
                params={{ memoryId: String(memory.id) }}
                search={{ edit: true }}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                aria-label={`Edit ${memory.title}`}
              >
                Edit
              </Link>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Delete ${memory.title}`}
                onClick={() => {
                  setDeleting(memory);
                }}
              >
                Delete
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <DeleteMemory
        memory={deleting}
        onDone={() => {
          setDeleting(null);
        }}
      />
    </section>
  );
}

/** Delete, after asking, as today. */
export function DeleteMemory({
  memory,
  onDone,
  onDeleted,
}: {
  memory: Memory | null;
  onDone: () => void;
  onDeleted?: () => void;
}) {
  const remove = useDeleteMemory();
  const toast = useToast();
  return (
    <Dialog
      open={memory !== null}
      onOpenChange={(open) => {
        if (!open) onDone();
      }}
      title={`Delete the memory “${memory?.title ?? ''}”?`}
      description="Claude stops getting it. This can’t be undone; Archive keeps it without sending it."
      footer={
        <>
          <Button onClick={onDone}>Cancel</Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => {
              if (!memory) return;
              remove.mutate(
                { path: { memoryId: memory.id } },
                {
                  onSuccess: () => {
                    toast('Memory deleted');
                    onDone();
                    onDeleted?.();
                  },
                  onError: (error) => {
                    toast(apiErrorMessage(error, 'Couldn’t delete it.'));
                  },
                },
              );
            }}
          >
            Delete memory
          </Button>
        </>
      }
    />
  );
}
