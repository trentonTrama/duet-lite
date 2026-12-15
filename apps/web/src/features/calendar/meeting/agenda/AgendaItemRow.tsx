import { listAgendaAgendaItemsQueryKey } from '@duet-lite/contract/react-query';
import type { AgendaItem, Conversation, Meeting } from '@duet-lite/contract/types';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useId, useState, type SyntheticEvent } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  Field,
  IconButton,
  Input,
  Markdown,
  Textarea,
} from '../../../../components/ui/index.ts';
import { cn } from '../../../../lib/cn.ts';
import { CommentsToggle, ItemComments } from './AgendaComments.tsx';
import { useAgendaBusy, useAgendaChanges } from './useAgenda.ts';

/** One item: its number, title, time and notes; covered or not; moved, changed or removed. */
export function AgendaItemRow({
  item,
  number,
  above,
  below,
  meeting,
  comments,
}: {
  item: AgendaItem;
  number: number;
  meeting: Meeting;
  /** The conversations tagged with this item. */
  comments: Conversation[];
  /** The positions of the items either side, if any: a move takes the neighbour's place. */
  above?: number;
  below?: number;
}) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [talking, setTalking] = useState(false);
  const panel = useId();
  const client = useQueryClient();
  const changes = useAgendaChanges();
  const busy = useAgendaBusy();
  const move = (position: number) => {
    changes.change.mutate({ path: { agendaItemId: item.id }, body: { position } });
  };
  const cover = (isDone: boolean) => {
    // Ticked at once: the list catches up when it's saved, and goes back if it isn't.
    client.setQueryData(
      listAgendaAgendaItemsQueryKey({ path: { agendaId: item.agendaId } }),
      (list: AgendaItem[] | undefined) =>
        list?.map((i) => (i.id === item.id ? { ...i, isDone } : i)),
    );
    changes.change.mutate({ path: { agendaItemId: item.id }, body: { isDone } });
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
    <div className="flex flex-col gap-2 py-2">
      <div className="flex items-start gap-3">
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
            cover(event.target.checked);
          }}
        />
        <div className="flex">
          <CommentsToggle
            item={item}
            count={comments.length}
            open={talking}
            controls={panel}
            onToggle={() => {
              setTalking(!talking);
            }}
          />
          <IconButton
            size="sm"
            label={`Move ${item.title} up`}
            disabled={above === undefined || busy}
            onClick={() => {
              if (above !== undefined) move(above);
            }}
          >
            <ArrowUp />
          </IconButton>
          <IconButton
            size="sm"
            label={`Move ${item.title} down`}
            disabled={below === undefined || busy}
            onClick={() => {
              if (below !== undefined) move(below);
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
              setRemoving(true);
            }}
          >
            <Trash2 />
          </IconButton>
        </div>
      </div>
      {talking && <ItemComments id={panel} meeting={meeting} item={item} comments={comments} />}
      <Dialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove “${item.title}”?`}
        description="Its notes go with it. This can’t be undone."
        footer={
          <>
            <Button
              onClick={() => {
                setRemoving(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={changes.remove.isPending}
              onClick={() => {
                changes.remove.mutate(
                  { path: { agendaItemId: item.id } },
                  {
                    onSuccess: () => {
                      setRemoving(false);
                    },
                  },
                );
              }}
            >
              Remove item
            </Button>
          </>
        }
      />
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
