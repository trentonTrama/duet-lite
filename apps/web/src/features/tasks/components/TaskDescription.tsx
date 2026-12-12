import type { Task } from '@duet-lite/contract/types';
import { useState } from 'react';
import { Button, Markdown, Textarea } from '../../../components/ui/index.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useTaskUpdate } from '../hooks/useTaskUpdate.ts';

/** The description, as Markdown, with Edit. An edit in progress survives live updates. */
export function TaskDescription({ task }: { task: Task }) {
  const [editing, setEditing] = useState(false);
  const { draft, setDraft, changedElsewhere, discard } = useDraft(task.description);
  const { update, isPending } = useTaskUpdate(task.id);
  const close = () => {
    discard();
    setEditing(false);
  };

  if (editing)
    return (
      <form
        className="mt-4 flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          update(
            { description: draft },
            {
              // The saved text may differ from the draft: rejoin it, so later changes show.
              onSuccess: close,
            },
          );
        }}
      >
        <Textarea
          aria-label="Description"
          rows={8}
          autoFocus
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey))
              event.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="flex items-center justify-end gap-2">
          {changedElsewhere && (
            <p className="m-0 mr-auto text-xs text-muted">
              It changed while you were editing.{' '}
              <Button variant="link" onClick={discard}>
                Take that version
              </Button>
            </p>
          )}
          <Button size="sm" onClick={close}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={isPending}>
            Save
          </Button>
        </div>
      </form>
    );

  return (
    <div className="group relative mt-4 rounded-lg border border-border bg-card p-4">
      <Button
        size="sm"
        variant="ghost"
        className="absolute top-2 right-2"
        onClick={() => {
          setEditing(true);
        }}
      >
        Edit
      </Button>
      {task.description ? (
        <Markdown className="pr-14">{task.description}</Markdown>
      ) : (
        <p className="m-0 text-sm text-muted">No description.</p>
      )}
    </div>
  );
}
