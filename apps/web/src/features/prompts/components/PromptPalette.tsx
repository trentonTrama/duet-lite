import { listPromptsOptions } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog, Input } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { useStartPrompt } from './AskFirst.tsx';

// Typing in a field, or a menu or dialog that's open, keeps its own keys.
const isBusy = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('dialog, [role=menu]') !== null);

/**
 * Today's action palette, on A from anywhere: type to filter, ↑↓ and Enter or 1–9 to pick. TODO
 * prompts run on the TODO that's open, and are left out when none is.
 */
export function PromptPalette() {
  const [open, setOpen] = useState(false);
  const { taskId, projectId } = useParams({ strict: false });
  const id = (param?: string) => (param && /^\d+$/.test(param) ? Number(param) : undefined);
  const task = id(taskId);
  // On a project's page, a new TODO goes in the project, as from its buttons.
  const { start, dialog } = useStartPrompt({ taskId: task, projectId: id(projectId) });

  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'a' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.isComposing || event.repeat) return;
      if (isBusy(event.target)) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener('keydown', keys);
    return () => {
      document.removeEventListener('keydown', keys);
    };
  }, []);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Run a prompt"
        footer={
          <>
            <span className="mr-auto self-center text-sm text-muted">
              {task === undefined
                ? 'Open a TODO to use TODO prompts'
                : `TODO prompts run on #${String(task)}`}
            </span>
            <Link
              to="/prompts"
              onClick={() => {
                setOpen(false);
              }}
              className="self-center text-sm text-link underline decoration-accent-300 underline-offset-2"
            >
              Manage prompts
            </Link>
          </>
        }
      >
        {open && (
          <Picker
            taskId={task}
            onPick={(prompt) => {
              setOpen(false);
              start(prompt);
            }}
          />
        )}
      </Dialog>
      {dialog}
    </>
  );
}

function Picker({ taskId, onPick }: { taskId?: number; onPick: (prompt: Prompt) => void }) {
  const prompts = useQuery(listPromptsOptions());
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const words = query.trim().toLowerCase();
  const results = (prompts.data ?? []).filter(
    (prompt) =>
      (prompt.place === 'new-task' || taskId !== undefined) &&
      prompt.title.toLowerCase().includes(words),
  );
  const current = Math.min(active, Math.max(0, results.length - 1));
  const list = useRef<HTMLUListElement>(null);
  // Keeps the highlighted one in sight as the arrows move through a long list.
  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  const pick = (index: number) => {
    const prompt = results[index];
    if (prompt) onPick(prompt);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') setActive(Math.min(current + 1, results.length - 1));
    else if (event.key === 'ArrowUp') setActive(Math.max(current - 1, 0));
    else if (event.key === 'Enter') pick(current);
    else if (/^[1-9]$/.test(event.key) && !query) pick(Number(event.key) - 1);
    else return;
    event.preventDefault();
  };
  const listId = 'prompt-palette-results';
  return (
    <div className="flex flex-col gap-3">
      <Input
        role="combobox"
        aria-label="Prompt"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={results.length ? `${listId}-${String(current)}` : undefined}
        placeholder="Type to filter, 1–9 to pick…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={keys}
      />
      {prompts.isPending ? (
        <p className="text-sm text-muted">Loading prompts…</p>
      ) : results.length === 0 ? (
        <p className="text-sm text-muted">
          {prompts.isError
            ? 'Couldn’t load the prompts.'
            : 'No prompts. Use Manage prompts to add one.'}
        </p>
      ) : (
        <ul ref={list} id={listId} role="listbox" aria-label="Prompts" className="flex flex-col">
          {results.map((prompt, index) => (
            <li
              key={prompt.id}
              id={`${listId}-${String(index)}`}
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
              <span aria-hidden className="w-3 text-xs text-muted">
                {index < 9 ? index + 1 : ''}
              </span>
              <span className="min-w-0 flex-1 truncate text-strong">
                <span aria-hidden>{prompt.icon} </span>
                {prompt.title}
              </span>
              <span className="text-xs text-muted">
                {prompt.place === 'new-task' ? 'new TODO' : `on #${String(taskId)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
