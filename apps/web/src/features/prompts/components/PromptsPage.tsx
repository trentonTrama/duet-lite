import { listPromptsOptions } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, LoadError, Loading } from '../../../components/ui/index.ts';
import { PromptEditor } from './PromptEditor.tsx';

const placeLabel = { 'new-task': 'new TODO', task: 'on this TODO' } as const;

/**
 * `#/prompts`: today's "Actions" manager, as a page. Each prompt with where it runs and whether it
 * asks first; New prompt and Edit open the form over it, as today.
 */
export function PromptsPage() {
  const prompts = useQuery(listPromptsOptions());
  // The prompt being edited as it was opened, or 'new'. The form follows the listed copy, so live
  // updates reach it; if that goes, deleted elsewhere, the form stays open on the last one seen.
  const [editing, setEditing] = useState<Prompt | 'new' | null>(null);
  const opened = editing === 'new' ? null : editing;
  const listed = opened && prompts.data?.find(({ id }) => id === opened.id);
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <div className="flex items-center gap-3">
        <h1 className="flex-1 text-2xl">Prompts</h1>
        <Button
          variant="primary"
          onClick={() => {
            setEditing('new');
          }}
        >
          New prompt
        </Button>
      </div>
      <p className="mt-3 text-sm text-body">
        One-click prompts. <strong>New TODO</strong> prompts create a TODO that Claude plans and
        works; <strong>On this TODO</strong> prompts post the prompt into the open TODO’s thread.
      </p>
      <div className="mt-5">
        {prompts.isPending ? (
          <Loading>Loading prompts…</Loading>
        ) : !prompts.data ? (
          // Only when there's nothing to show: a refetch that fails keeps the list.
          <LoadError
            error={prompts.error}
            what="Couldn’t load the prompts."
            onRetry={() => void prompts.refetch()}
          />
        ) : prompts.data.length === 0 ? (
          <p className="py-4 text-sm text-muted">No prompts yet.</p>
        ) : (
          <ul aria-label="Prompts" className="flex flex-col divide-y divide-border-subtle">
            {prompts.data.map((item) => (
              <PromptLine
                key={item.id}
                prompt={item}
                onEdit={() => {
                  setEditing(item);
                }}
              />
            ))}
          </ul>
        )}
      </div>
      <PromptEditor
        // A fresh form for each prompt, so one's drafts never show on another.
        key={editing === 'new' ? 'new' : (editing?.id ?? 'closed')}
        open={editing !== null}
        prompt={listed ?? opened ?? undefined}
        isGone={Boolean(opened && prompts.data && !listed)}
        onClose={() => {
          setEditing(null);
        }}
      />
    </div>
  );
}

function PromptLine({ prompt, onEdit }: { prompt: Prompt; onEdit: () => void }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="min-w-0 flex-1 text-sm">
        {/* The icon is the user's own emoji, shown as text beside the name. */}
        <span aria-hidden>{prompt.icon} </span>
        <strong className="font-medium text-strong">{prompt.title}</strong>
        <span className="text-muted">
          {' · '}
          {placeLabel[prompt.place]}
          {prompt.question ? ' · asks first' : ''}
        </span>
      </span>
      <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${prompt.title}`}>
        Edit
      </Button>
    </li>
  );
}
