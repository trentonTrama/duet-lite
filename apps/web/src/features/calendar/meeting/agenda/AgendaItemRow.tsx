import type { AgendaItem } from '@duet-lite/contract/types';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import {
  Button,
  Checkbox,
  Field,
  IconButton,
  Input,
  Markdown,
  Textarea,
} from '../../../../components/ui/index.ts';
import { cn } from '../../../../lib/cn.ts';
import { useAgendaChanges } from './useAgenda.ts';

/** One item: its number, title, time and notes; covered or not; moved, changed or removed. */
export function AgendaItemRow({
  item,
  number,
  first,
  last,
}: {
  item: AgendaItem;
  number: number;
  first: boolean;
  last: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const changes = useAgendaChanges();
  const busy = changes.change.isPending || changes.remove.isPending;
  const move = (by: number) => {
    changes.change.mutate({
      path: { agendaItemId: item.id },
      body: { position: item.position + by },
    });
  };
  if (editing) {
    return (
      <ItemForm
        item={item}
        onDone={() => {
          setEditing(false);
        }}
      />
    );
  }
  return (
    <div className="flex items-start gap-3 py-2">
      <span className="w-5 pt-0.5 text-right font-mono text-xs text-muted">{number}.</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <span className={cn('text-sm font-medium text-strong', item.isDone && 'line-through')}>
            {item.title}
          </span>
          {item.minutes !== null && (
            <span className="font-mono text-2xs text-muted">{item.minutes} min</span>
          )}
        </div>
        {item.notes && (
          <Markdown className="text-sm" headingStart={4}>
            {item.notes}
          </Markdown>
        )}
      </div>
      <Checkbox
        label={<span className="text-xs text-muted">Covered</span>}
        aria-label={`Covered: ${item.title}`}
        checked={item.isDone}
        disabled={busy}
        onChange={(event) => {
          changes.change.mutate({
            path: { agendaItemId: item.id },
            body: { isDone: event.target.checked },
          });
        }}
      />
      <div className="flex">
        <IconButton
          size="sm"
          label={`Move ${item.title} up`}
          disabled={first || busy}
          onClick={() => {
            move(-1);
          }}
        >
          <ArrowUp />
        </IconButton>
        <IconButton
          size="sm"
          label={`Move ${item.title} down`}
          disabled={last || busy}
          onClick={() => {
            move(1);
          }}
        >
          <ArrowDown />
        </IconButton>
        <IconButton
          size="sm"
          label={`Change ${item.title}`}
          onClick={() => {
            setEditing(true);
          }}
        >
          <Pencil />
        </IconButton>
        <IconButton
          size="sm"
          label={`Remove ${item.title}`}
          disabled={busy}
          onClick={() => {
            changes.remove.mutate({ path: { agendaItemId: item.id } });
          }}
        >
          <Trash2 />
        </IconButton>
      </div>
    </div>
  );
}

/** Changes an item, or adds one at the end of `agendaId`'s agenda when there's no item. */
export function ItemForm({
  item,
  agendaId,
  onDone,
}: {
  item?: AgendaItem;
  agendaId?: number;
  onDone?: () => void;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [minutes, setMinutes] = useState(item?.minutes?.toString() ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [tried, setTried] = useState(false);
  const changes = useAgendaChanges();
  const pending = changes.add.isPending || changes.change.isPending;
  const empty = !title.trim();
  const time = minutes.trim() === '' ? null : Number(minutes);
  const badTime = time !== null && (!Number.isInteger(time) || time < 0);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (empty || badTime) return;
    const body = { title: title.trim(), minutes: time };
    const done = {
      onSuccess: () => {
        setTitle('');
        setMinutes('');
        setNotes('');
        setTried(false);
        onDone?.();
      },
    };
    if (item) {
      changes.change.mutate({ path: { agendaItemId: item.id }, body: { ...body, notes } }, done);
    } else if (agendaId !== undefined) {
      changes.add.mutate({ path: { agendaId }, body }, done);
    }
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={item ? `Change ${item.title}` : 'Add an item'}
      className="flex flex-col gap-2 py-2"
    >
      <div className="flex items-start gap-2">
        <Field
          label="Item"
          className="min-w-0 flex-1"
          error={tried && empty ? 'Give it a title' : undefined}
        >
          <Input
            size="sm"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </Field>
        <Field
          label="Minutes"
          className="w-24"
          error={tried && badTime ? 'A whole number' : undefined}
        >
          <Input
            size="sm"
            type="number"
            min={0}
            step={5}
            value={minutes}
            onChange={(event) => {
              setMinutes(event.target.value);
            }}
          />
        </Field>
      </div>
      {item && (
        <Field label="Notes" hint="Markdown">
          <Textarea
            rows={3}
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
            }}
          />
        </Field>
      )}
      <div className="flex justify-end gap-2">
        {onDone && (
          <Button size="sm" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button size="sm" type="submit" disabled={pending}>
          {item ? 'Save' : 'Add item'}
        </Button>
      </div>
    </form>
  );
}
