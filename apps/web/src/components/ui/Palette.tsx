import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Input } from './Input.tsx';

export interface PaletteProps<Item> {
  /** Names the box to type in. */
  label: string;
  /** Names the list of results. */
  listLabel: string;
  placeholder: string;
  /** What's offered for what's typed, best first. */
  results: (query: string) => readonly Item[];
  itemKey: (item: Item) => string | number;
  renderItem: (item: Item, index: number) => ReactNode;
  onPick: (item: Item) => void;
  /** 1–9 picks the first nine while nothing is typed, as in today's action palette. */
  numbered?: boolean;
  /** Shown instead of the list while it loads or when it couldn't, and when nothing matches. */
  status?: ReactNode;
  empty: ReactNode;
}

/**
 * Today's palettes (⌘K, A): type to filter, ↑↓ to move, Enter or a click to pick. Focus stays in
 * the box, and the list follows it as a combobox's options.
 */
export function Palette<Item>({
  label,
  listLabel,
  placeholder,
  results,
  itemKey,
  renderItem,
  onPick,
  numbered = false,
  status,
  empty,
}: PaletteProps<Item>) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const items = results(query);
  const current = Math.min(active, Math.max(0, items.length - 1));
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${String(index)}`;
  // Keeps the highlighted one in sight as the arrows move through a long list, and as typing
  // narrows it.
  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: 'nearest' });
  }, [current, query]);
  const pick = (index: number) => {
    const item = items[index];
    if (item !== undefined) onPick(item);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') setActive(Math.min(current + 1, items.length - 1));
    else if (event.key === 'ArrowUp') setActive(Math.max(current - 1, 0));
    else if (event.key === 'Enter') pick(current);
    else if (numbered && /^[1-9]$/.test(event.key) && !query) pick(Number(event.key) - 1);
    else return;
    event.preventDefault();
  };
  const shown = status ?? (items.length ? undefined : empty);
  return (
    <div className="flex flex-col gap-3">
      <Input
        role="combobox"
        aria-label={label}
        aria-expanded={!shown}
        aria-controls={listId}
        aria-activedescendant={shown ? undefined : optionId(current)}
        autoComplete="off"
        placeholder={placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={keys}
      />
      {shown ? (
        <p className="m-0 text-sm text-muted">{shown}</p>
      ) : (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={listLabel}
          className="m-0 flex max-h-96 list-none flex-col overflow-y-auto p-0"
        >
          {items.map((item, index) => (
            <li
              key={itemKey(item)}
              id={optionId(index)}
              role="option"
              aria-selected={index === current}
              onClick={() => {
                pick(index);
              }}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm',
                index === current && 'bg-paper-1',
              )}
            >
              {numbered && (
                <span aria-hidden className="w-3 font-mono text-xs text-muted">
                  {index < 9 ? index + 1 : ''}
                </span>
              )}
              {renderItem(item, index)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
