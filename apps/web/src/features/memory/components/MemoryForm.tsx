import { listProjectsOptions } from '@duet-lite/contract/react-query';
import type { Memory, MemoryKind } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, type SyntheticEvent } from 'react';
import {
  Button,
  Checkbox,
  Dictate,
  Field,
  Input,
  Select,
  stopDictation,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useCreateMemory, useUpdateMemory } from '../hooks/useMemoryChanges.ts';
import { kindLabel, kinds } from '../kinds.ts';

/** `#/mem/new`, as today's form. */
export function NewMemoryPage() {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="mb-5 text-2xl">New memory</h1>
      <MemoryForm />
    </div>
  );
}

/**
 * A new memory's form, or a memory's, on its page. Each field is a draft over the saved copy, so a
 * live update never overwrites what's being typed.
 */
export function MemoryForm({ memory, onDone }: { memory?: Memory; onDone?: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const projects = useQuery(listProjectsOptions());
  const title = useDraft(memory?.title ?? '');
  const body = useDraft(memory?.body ?? '');
  const bodyBox = useRef<HTMLTextAreaElement>(null);
  // Today's default for a new one.
  const kind = useDraft(memory?.kind ?? 'fact');
  const project = useDraft(String(memory?.projectId ?? ''));
  const pinned = useDraft(String(memory?.isPinned ?? false));
  const create = useCreateMemory();
  const update = useUpdateMemory();
  const error = create.error ?? update.error;
  const changedElsewhere = [title, body, kind, project, pinned].some((d) => d.changedElsewhere);
  const isReady = title.draft.trim() !== '';
  const projectId = project.draft ? Number(project.draft) : null;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!isReady) return;
    stopDictation();
    const fields = {
      title: title.draft.trim(),
      body: body.draft,
      kind: kind.draft as MemoryKind,
      projectId,
      isPinned: pinned.draft === 'true',
    };
    if (memory)
      update.mutate(
        // Edited by the user, it's been looked at.
        { path: { memoryId: memory.id }, body: { ...fields, isReviewed: true } },
        {
          onSuccess: () => {
            toast('Saved');
            onDone?.();
          },
        },
      );
    else
      create.mutate(
        { body: fields },
        {
          onSuccess: (created) => {
            toast('Saved');
            void navigate({ to: '/mem/$memoryId', params: { memoryId: String(created.id) } });
          },
        },
      );
  };

  return (
    <form
      onSubmit={submit}
      // What the API refused was about the old values: changing one clears it.
      onChange={() => {
        if (create.error) create.reset();
        if (update.error) update.reset();
      }}
      autoComplete="off"
      className="flex flex-col gap-5"
    >
      {changedElsewhere && (
        <p role="status" className="text-sm text-body">
          This memory changed while you were editing. Saving keeps your version.
        </p>
      )}
      <Field label="Title" hint="Short: who or what it’s about." required>
        <Input
          value={title.draft}
          maxLength={120}
          onChange={(event) => {
            title.setDraft(event.target.value);
          }}
          placeholder="Jane Doe (Acme buyer)"
        />
      </Field>
      <Field label="What to remember">
        <Textarea
          ref={bodyBox}
          rows={6}
          value={body.draft}
          onChange={(event) => {
            body.setDraft(event.target.value);
          }}
          placeholder="Prefers email over Slack. Out on Fridays. Signs off contracts only after legal approves."
        />
      </Field>
      <Dictate target={bodyBox} onChange={body.setDraft} labelled />
      <div className="flex flex-wrap gap-4">
        <Field label="Kind" className="min-w-40 flex-1">
          <Select
            value={kind.draft}
            onChange={(event) => {
              kind.setDraft(event.target.value);
            }}
          >
            {kinds.map((value) => (
              <option key={value} value={value}>
                {kindLabel[value]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Applies to" className="min-w-52 flex-[2]">
          <Select
            value={project.draft}
            onChange={(event) => {
              project.setDraft(event.target.value);
            }}
          >
            <option value="">All work</option>
            {/* The project it applies to still shows while the list loads, or if it's gone. */}
            {projectId !== null && !projects.data?.some(({ id }) => id === projectId) && (
              <option value={projectId}>Project {projectId}</option>
            )}
            {projects.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.key} · {item.title}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Checkbox
        label="Pin: always send it first, even when memory is full"
        checked={pinned.draft === 'true'}
        onChange={(event) => {
          pinned.setDraft(String(event.target.checked));
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-danger-600">
          {apiErrorMessage(error, 'Couldn’t save the memory.')}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button
          onClick={() => {
            if (onDone) onDone();
            else void navigate({ to: '/mem' });
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={!isReady || create.isPending || update.isPending}
        >
          {memory ? 'Save' : 'Save memory'}
        </Button>
      </div>
    </form>
  );
}
