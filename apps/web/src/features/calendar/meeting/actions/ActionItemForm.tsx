import type { ActionItem, Meeting } from '@duet-lite/contract/types';
import { useState, type SyntheticEvent } from 'react';
import { Button, Field, Input } from '../../../../components/ui/index.ts';
import { useActionItemChanges } from './useActionItems.ts';

/** Adds an action item, or changes one: what, who, and by when. */
export function ActionItemForm({
  meeting,
  item,
  onDone,
}: {
  meeting: Meeting;
  item?: ActionItem;
  onDone?: () => void;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [owner, setOwner] = useState(item?.owner ?? '');
  const [dueOn, setDueOn] = useState(item?.dueOn ?? '');
  const [tried, setTried] = useState(false);
  const changes = useActionItemChanges(meeting);
  const empty = !title.trim();
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (empty || changes.pending || !changes.ready) return;
    const body = { title: title.trim(), owner: owner.trim() || null, dueOn: dueOn || null };
    const done = () => {
      setTitle('');
      setOwner('');
      setDueOn('');
      setTried(false);
      onDone?.();
    };
    if (item) {
      changes.change.mutate({ path: { actionItemId: item.id }, body }, { onSuccess: done });
    } else {
      // The hook's toast says why it failed; the form keeps what was typed.
      changes.add(body).then(done, () => undefined);
    }
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={item ? `Change ${item.title}` : 'Add an action item'}
      onKeyDown={(event) => {
        if (item && event.key === 'Escape') onDone?.();
      }}
      className="flex flex-wrap items-start gap-2 py-2"
    >
      <Field
        label="Action item"
        className="min-w-0 flex-1 basis-60"
        error={tried && empty ? 'Say what was agreed' : undefined}
      >
        <Input
          size="sm"
          // Changing one starts in it, where the Change button was.
          autoFocus={Boolean(item)}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </Field>
      <Field label="Who" className="w-32">
        <Input
          size="sm"
          value={owner}
          onChange={(event) => {
            setOwner(event.target.value);
          }}
        />
      </Field>
      <Field label="Due" className="w-40">
        <Input
          size="sm"
          type="date"
          value={dueOn}
          onChange={(event) => {
            setDueOn(event.target.value);
          }}
        />
      </Field>
      <div className="flex gap-1 self-end">
        {item && (
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button size="sm" type="submit" disabled={changes.pending || !changes.ready}>
          {item ? 'Save' : 'Add'}
        </Button>
      </div>
    </form>
  );
}
