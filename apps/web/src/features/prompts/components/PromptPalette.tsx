import { listPromptsOptions } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { Dialog, Palette } from '../../../components/ui/index.ts';
import { useCommand } from '../../../lib/commands.ts';
import { useStartPrompt } from './AskFirst.tsx';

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

  // A, from the app's keymap.
  useCommand('prompts', () => {
    setOpen(true);
  });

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
  return (
    <Palette
      label="Prompt"
      listLabel="Prompts"
      placeholder="Type to filter, 1–9 to pick…"
      numbered
      results={(query) => {
        const words = query.trim().toLowerCase();
        return (prompts.data ?? []).filter(
          (prompt) =>
            (prompt.place === 'new-task' || taskId !== undefined) &&
            prompt.title.toLowerCase().includes(words),
        );
      }}
      itemKey={(prompt) => prompt.id}
      onPick={onPick}
      status={
        prompts.isPending
          ? 'Loading prompts…'
          : prompts.isError
            ? 'Couldn’t load the prompts.'
            : undefined
      }
      empty="No prompts. Use Manage prompts to add one."
      renderItem={(prompt) => (
        <>
          <span className="min-w-0 flex-1 truncate text-strong">
            <span aria-hidden>{prompt.icon} </span>
            {prompt.title}
          </span>
          <span className="text-xs text-muted">
            {prompt.place === 'new-task' ? 'new TODO' : `on #${String(taskId)}`}
          </span>
        </>
      )}
    />
  );
}
