import { getAppInfoOptions } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useId, useState, type SyntheticEvent } from 'react';
import {
  Button,
  Dialog,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useCreatePrompt, useDeletePrompt, useUpdatePrompt } from '../hooks/usePromptChanges.ts';

type Props = {
  open: boolean;
  prompt?: Prompt;
  /** Deleted elsewhere while open: what was typed stays to copy, but can't be saved. */
  isGone?: boolean;
  onClose: () => void;
};

/**
 * Today's action form, for a new prompt or a saved one, with Delete. Each field is a draft over
 * the saved copy, so a live update never overwrites what's being typed.
 */
export function PromptEditor({ open, prompt, isGone = false, onClose }: Props) {
  const formId = useId();
  const toast = useToast();
  const appInfo = useQuery({ ...getAppInfoOptions(), enabled: open });
  const icon = useDraft(prompt?.icon ?? '');
  const title = useDraft(prompt?.title ?? '');
  const place = useDraft(prompt?.place ?? 'new-task');
  const instructions = useDraft(prompt?.instructions ?? '');
  const question = useDraft(prompt?.question ?? '');
  const cwd = useDraft(prompt?.cwd ?? '');
  const [deleting, setDeleting] = useState(false);
  const create = useCreatePrompt();
  const update = useUpdatePrompt();
  const remove = useDeletePrompt();
  const error = create.error ?? update.error;
  const drafts = [icon, title, place, instructions, question, cwd];
  const isReady = title.draft.trim() !== '' && instructions.draft.trim() !== '';
  const isNewTask = place.draft === 'new-task';

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!isReady || isGone) return;
    const body = {
      title: title.draft.trim(),
      // Left empty, the server keeps the one saved, or gives a new prompt its default.
      ...(icon.draft.trim() ? { icon: icon.draft.trim() } : {}),
      place: isNewTask ? ('new-task' as const) : ('task' as const),
      instructions: instructions.draft,
      question: question.draft.trim() || null,
      // Only a new TODO has its own folder: a message runs where its TODO does.
      cwd: isNewTask ? cwd.draft.trim() || null : null,
    };
    const done = (message: string) => () => {
      toast(message);
      onClose();
    };
    if (prompt)
      update.mutate({ path: { promptId: prompt.id }, body }, { onSuccess: done('Saved') });
    else create.mutate({ body }, { onSuccess: done('Prompt created') });
  };

  const deleteNow = () => {
    if (!prompt) return;
    remove.mutate(
      { path: { promptId: prompt.id } },
      {
        onSuccess: () => {
          toast('Prompt deleted');
          onClose();
        },
        onError: (failure) => {
          toast(apiErrorMessage(failure, 'Couldn’t delete it.'));
        },
      },
    );
  };

  const close = () => {
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={prompt ? `Edit ${prompt.title}` : 'New prompt'}
      footer={
        deleting ? (
          <>
            <span className="mr-auto self-center text-sm text-body">
              Delete the prompt “{prompt?.title}”?
            </span>
            <Button
              onClick={() => {
                setDeleting(false);
              }}
            >
              Keep it
            </Button>
            <Button variant="danger" disabled={remove.isPending} onClick={deleteNow}>
              Delete prompt
            </Button>
          </>
        ) : (
          <>
            {prompt && !isGone && (
              <Button
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  setDeleting(true);
                }}
              >
                Delete
              </Button>
            )}
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={!isReady || isGone || create.isPending || update.isPending}
            >
              {prompt ? 'Save' : 'Create'}
            </Button>
          </>
        )
      }
    >
      <form
        id={formId}
        onSubmit={submit}
        // What the API refused was about the old values: changing one clears it.
        onChange={() => {
          if (create.error) create.reset();
          if (update.error) update.reset();
        }}
        autoComplete="off"
        className="flex flex-col gap-4"
      >
        {isGone ? (
          <p role="status" className="text-sm text-body">
            This prompt was deleted elsewhere, so it can’t be saved. Copy anything you need.
          </p>
        ) : (
          drafts.some((draft) => draft.changedElsewhere) && (
            <p role="status" className="text-sm text-body">
              This prompt changed while you were editing. Saving keeps your version.
            </p>
          )
        )}
        <div className="flex gap-3">
          <Field label="Icon" className="w-20">
            <Input
              value={icon.draft}
              onChange={(event) => {
                icon.setDraft(event.target.value);
              }}
            />
          </Field>
          <Field label="Button label" required className="flex-1">
            <Input
              value={title.draft}
              onChange={(event) => {
                title.setDraft(event.target.value);
              }}
              placeholder="After a meeting"
            />
          </Field>
        </div>
        <Field label="Runs as">
          <Select
            value={place.draft}
            onChange={(event) => {
              place.setDraft(event.target.value);
            }}
          >
            <option value="new-task">A new TODO (Claude plans and works it)</option>
            <option value="task">A message on the open TODO</option>
          </Select>
        </Field>
        <Field label="Prompt for Claude" required>
          <Textarea
            rows={8}
            value={instructions.draft}
            onChange={(event) => {
              instructions.setDraft(event.target.value);
            }}
            placeholder="Find the meeting I just had, gather the notes, list decisions and my action items, add a TODO for each, and draft a follow-up email."
          />
        </Field>
        <Field label="Ask me first" hint="Optional. What you type is added to the prompt.">
          <Input
            value={question.draft}
            onChange={(event) => {
              question.setDraft(event.target.value);
            }}
            placeholder="Which meeting? (blank = the one that just ended)"
          />
        </Field>
        {isNewTask && (
          <Field
            label="Working directory"
            hint="Optional. Left empty, Claude works in the default folder."
          >
            <Input
              value={cwd.draft}
              onChange={(event) => {
                cwd.setDraft(event.target.value);
              }}
              placeholder={appInfo.data?.defaultCwd}
              className="font-mono"
            />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger-600">
            {apiErrorMessage(error, 'Couldn’t save the prompt.')}
          </p>
        )}
      </form>
    </Dialog>
  );
}
