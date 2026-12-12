import { useId, useState, type SyntheticEvent } from 'react';
import { Button, Dialog, Field, Input } from '../../../components/ui/index.ts';
import { newArtifactName, starterContent } from '../format.ts';
import { errorMessage, useCreateArtifact, type ArtifactOwner } from '../hooks/useArtifacts.ts';

export type NewArtifactDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: ArtifactOwner;
  /** The names already there: typing one opens it rather than failing. */
  existing: string[];
  /** Called with the name to open, and whether it was just made. */
  onOpen: (name: string, isNew: boolean) => void;
};

/** Asks for a file name, as today's "New artifact" does, and makes the file. */
export function NewArtifactDialog({
  open,
  onOpenChange,
  owner,
  existing,
  onOpen,
}: NewArtifactDialogProps) {
  const [typed, setTyped] = useState('notes.md');
  const create = useCreateArtifact(owner);
  const formId = useId();
  const close = () => {
    create.reset();
    onOpenChange(false);
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const name = newArtifactName(typed);
    if (!name) return;
    if (existing.includes(name)) {
      onOpen(name, false);
      return;
    }
    create.mutate(
      { name, content: starterContent(name) },
      {
        onSuccess: (document) => {
          setTyped('notes.md');
          onOpen(document.name, true);
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else close();
      }}
      title="New artifact"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Field
          label="File name"
          hint="For example research-notes.md or data.csv. Without an extension it’s Markdown."
          error={create.isError ? errorMessage(create.error, 'Couldn’t create it.') : undefined}
          required
        >
          <Input
            value={typed}
            autoFocus
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
      </form>
    </Dialog>
  );
}
