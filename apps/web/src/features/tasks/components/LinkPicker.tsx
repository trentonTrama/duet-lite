import type { Task } from '@duet-lite/contract/types';
import { taskStatusLook } from '@duet-lite/design-system';
import { useId, useRef, useState } from 'react';
import { Button, Input } from '../../../components/ui/index.ts';
import { isClosed } from '../taskGroups.ts';

// As today's options read: `#12 Plan the offsite`, with `(done)` or `(dismissed)` when it's closed.
const option = (task: Task) =>
  `#${task.id} ${task.title}${isClosed(task) ? ` (${taskStatusLook[task.status].label.toLowerCase()})` : ''}`;

interface LinkPickerProps {
  candidates: readonly Task[];
  /** Called once: the picker closes after it, or is opened again for another. */
  onPick: (taskId: number) => void;
  onCancel: () => void;
}

/**
 * Finds a TODO to link by name or number, as today: pick one from the list, or type `#12` and press
 * Enter. Escape or Cancel closes it.
 */
export function LinkPicker({ candidates, onPick, onCancel }: LinkPickerProps) {
  const listId = useId();
  const [text, setText] = useState('');
  // Choosing from the list with the keyboard fills the field and then presses Enter: one link.
  const picked = useRef(false);
  const pick = (value: string) => {
    const match = /^#?(\d+)/.exec(value.trim());
    const id = match ? Number(match[1]) : NaN;
    if (picked.current || !candidates.some((task) => task.id === id)) return;
    picked.current = true;
    onPick(id);
  };
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <Input
          size="sm"
          autoFocus
          aria-label="Find a TODO to link"
          placeholder="Find a TODO by name or #number…"
          autoComplete="off"
          list={listId}
          value={text}
          onChange={(event) => {
            const { value } = event.target;
            setText(value);
            // Choosing from the list fills in a whole option: link it right away.
            if (candidates.some((task) => option(task) === value)) pick(value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') pick(text);
            if (event.key === 'Escape') onCancel();
          }}
        />
        <datalist id={listId}>
          {candidates.map((task) => (
            <option key={task.id} value={option(task)} />
          ))}
        </datalist>
      </div>
      <Button size="sm" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
