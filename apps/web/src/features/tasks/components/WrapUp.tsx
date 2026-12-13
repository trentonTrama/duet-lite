import { createTaskRun, updateTask } from '@duet-lite/contract';
import { getTaskQueryKey, listTaskRunsQueryKey } from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  Dictate,
  Field,
  stopDictation,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { postInTask } from '../hooks/postInTask.ts';
import { errorMessage, refreshTaskLists } from '../hooks/useTaskUpdate.ts';

interface WrapUpProps {
  task: Task;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Setting a TODO to Done, as today: final notes kept as a `wrap-up` message, and, if Claude worked on
 * it, a `lessons` run in which Claude reflects on how it could have helped better.
 */
export function WrapUp({ task, open, onOpenChange }: WrapUpProps) {
  // Mounted only while open, so each time starts from a clean form.
  return open ? <WrapUpForm task={task} onOpenChange={onOpenChange} /> : null;
}

function WrapUpForm({ task, onOpenChange }: Omit<WrapUpProps, 'open'>) {
  const client = useQueryClient();
  const toast = useToast();
  // Lessons only mean something if Claude did some of the work.
  const worked = task.lastRunStatus !== null;
  const [notes, setNotes] = useState('');
  const [lessons, setLessons] = useState(worked);
  const sending = useRef(false);
  // What already went through, so trying again after a failure doesn't post the same notes twice.
  const did = useRef<{ status: boolean; notes: string | null }>({ status: false, notes: null });
  const field = useRef<HTMLTextAreaElement>(null);
  // Chrome focuses the dialog's scrolling body on open; typing starts in the notes, as today.
  useEffect(() => {
    field.current?.focus();
  }, []);

  const path = { taskId: task.id };
  const wrapUp = useMutation({
    mutationFn: async () => {
      if (!did.current.status) {
        await updateTask({ throwOnError: true, path, body: { status: 'done' } });
        did.current.status = true;
      }
      const kept = notes.trim();
      if (kept && did.current.notes !== kept) {
        await postInTask(client, task.id, kept, null, 'wrap-up');
        did.current.notes = kept;
      }
      if (lessons && worked)
        await createTaskRun({ throwOnError: true, path, body: { kind: 'lessons' } });
    },
    onSuccess: () => {
      onOpenChange(false);
      toast(lessons && worked ? 'Done · Claude is writing lessons learned' : 'Marked done');
    },
    onError: (error) => {
      toast(errorMessage(error, 'Couldn’t wrap it up. Try again.'));
    },
    onSettled: () => {
      sending.current = false;
      void client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) });
      void client.invalidateQueries({ queryKey: listTaskRunsQueryKey({ path }) });
      void refreshTaskLists(client);
    },
  });
  const submit = () => {
    // isPending only changes on the next render: a second ⌘↵ in the same tick must not post twice.
    if (sending.current) return;
    sending.current = true;
    stopDictation();
    wrapUp.mutate();
  };

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={`Wrap up #${task.id} · ${task.title}`}
      footer={
        <>
          <Button
            disabled={wrapUp.isPending}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button variant="primary" disabled={wrapUp.isPending} onClick={submit}>
            Mark done <kbd className="font-mono text-2xs opacity-80">⌘↵</kbd>
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
        }}
      >
        <Field id="wrap-up-notes" label="Final notes" hint="Optional. Kept in its conversation">
          <Textarea
            ref={field}
            rows={5}
            placeholder="How it turned out, what you sent, what Claude got wrong or should do differently…"
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
            }}
          />
        </Field>
        {/* Notes can be spoken, as today. */}
        <Dictate target={field} onChange={setNotes} labelled />
        <Checkbox
          label="Ask Claude for lessons learned: how it could have helped better on this TODO"
          description={
            worked ? 'Your notes count most. It only reflects.' : 'Claude never worked on it.'
          }
          checked={lessons && worked}
          disabled={!worked}
          onChange={(event) => {
            setLessons(event.target.checked);
          }}
        />
      </form>
    </Dialog>
  );
}
