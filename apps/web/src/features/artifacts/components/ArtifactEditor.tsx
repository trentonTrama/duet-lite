import type { Document } from '@duet-lite/contract/types';
import { useBlocker } from '@tanstack/react-router';
import type { KeyboardEvent } from 'react';
import { Button, Textarea, useToast } from '../../../components/ui/index.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { errorMessage, isConflict, useSaveArtifact } from '../hooks/useArtifacts.ts';

export type ArtifactEditorProps = {
  document: Document;
  /** What the file says now. A live update may change it while the editor is open. */
  saved: string;
  onDone: () => void;
};

/**
 * A text artifact in a plain editor: ⌘S saves, Escape leaves when nothing changed, as today. What's
 * typed is never replaced by a live update; if the file changes meanwhile, it says so.
 */
export function ArtifactEditor({ document, saved, onDone }: ArtifactEditorProps) {
  const { draft, setDraft, edited, changedElsewhere, discard } = useDraft(saved);
  const save = useSaveArtifact();
  const toast = useToast();
  const label = `Edit ${document.name}`;

  // Leaving with unsaved changes asks first, as today: for another page of the app as much as
  // for closing the window, which `beforeunload` alone would miss.
  useBlocker({
    shouldBlockFn: () => !window.confirm('Discard unsaved changes to this artifact?'),
    disabled: !edited,
    enableBeforeUnload: edited,
  });

  const submit = () => {
    if (save.isPending) return;
    save.mutate(
      // From the version the edit started on: a change made meanwhile is refused, not lost.
      {
        path: { documentId: document.id },
        body: { content: draft, lastSeenAt: document.updatedAt },
      },
      {
        onSuccess: () => {
          toast('Saved');
          onDone();
        },
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      submit();
    }
    if (event.key === 'Escape' && !edited) onDone();
  };

  const conflict = save.isError && isConflict(save.error);

  return (
    <div className="flex flex-col gap-3">
      {(changedElsewhere || conflict) && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-md bg-warning-100 px-3 py-2 text-sm text-warning-600"
        >
          <span className="flex-1">
            {document.name} changed since you started editing. Your text is still here: save again
            to replace the new version with it.
          </span>
          <Button
            size="sm"
            onClick={() => {
              discard();
              save.reset();
            }}
          >
            Take the new version
          </Button>
        </div>
      )}
      {save.isError && !conflict && (
        <p role="alert" className="text-sm text-danger-600">
          {errorMessage(save.error, 'Couldn’t save it.')}
        </p>
      )}
      <Textarea
        mono
        aria-label={label}
        value={draft}
        spellCheck={false}
        autoFocus
        rows={24}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onKeyDown={onKeyDown}
        className="min-h-[60vh]"
      />
      <div className="flex justify-end gap-2">
        <Button
          onClick={() => {
            if (edited && !window.confirm('Discard unsaved changes to this artifact?')) return;
            onDone();
          }}
        >
          Cancel
        </Button>
        <Button variant="primary" onClick={submit} disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save'}
          <kbd className="font-mono text-2xs opacity-80">⌘S</kbd>
        </Button>
      </div>
    </div>
  );
}
