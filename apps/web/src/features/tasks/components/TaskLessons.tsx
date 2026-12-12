import { createTaskRun } from '@duet-lite/contract';
import {
  getDocumentContentOptions,
  getTaskQueryKey,
  listTaskDocumentsOptions,
} from '@duet-lite/contract/react-query';
import type { Document, Task } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useRef, type ReactNode } from 'react';
import { Button, Markdown, useToast } from '../../../components/ui/index.ts';
import { errorMessage } from '../hooks/useTaskUpdate.ts';

const box = 'mt-4 rounded-lg border border-border bg-card';

/**
 * Lessons learned, pinned on a done TODO as today: what Claude wrote in its `lessons` run, or a way
 * to ask for it if that was skipped.
 */
export function TaskLessons({ task }: { task: Task }) {
  const documents = useQuery({
    ...listTaskDocumentsOptions({ path: { taskId: task.id } }),
    enabled: task.status === 'done',
  });
  if (task.status !== 'done') return null;
  if (documents.isError && !documents.data)
    return (
      <p role="alert" className="mt-4 text-sm text-danger-600">
        Couldn’t load the lessons learned.{' '}
        <Button size="sm" variant="ghost" onClick={() => void documents.refetch()}>
          Try again
        </Button>
      </p>
    );
  if (!documents.data) return null;
  // The latest, if Claude was asked more than once.
  const lessons = documents.data
    .filter((document) => document.kind === 'lessons')
    .reduce<Document | undefined>(
      (last, document) => (!last || document.updatedAt > last.updatedAt ? document : last),
      undefined,
    );
  return lessons ? <Lessons task={task} lessons={lessons} /> : <NoLessons task={task} />;
}

function Lessons({ task, lessons }: { task: Task; lessons: Document }) {
  const content = useQuery(getDocumentContentOptions({ path: { documentId: lessons.id } }));
  return (
    <section aria-label="Lessons learned" className={box}>
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        <h2 className="m-0 text-sm font-medium text-strong">Lessons learned</h2>
        <span className="text-xs text-muted">how Claude could have helped better</span>
        <span className="flex-1" />
        <Link
          to="/t/$taskId/a/$"
          params={{ taskId: String(task.id), _splat: lessons.name }}
          className="text-sm text-link underline decoration-accent-300 underline-offset-2"
        >
          Edit
        </Link>
      </div>
      <div className="px-3 py-2 text-sm">
        {content.data !== undefined ? (
          <Markdown>{content.data}</Markdown>
        ) : content.isError ? (
          <p role="alert" className="m-0 text-danger-600">
            Couldn’t load them.{' '}
            <Button size="sm" variant="ghost" onClick={() => void content.refetch()}>
              Try again
            </Button>
          </p>
        ) : (
          <p className="m-0 text-muted">Loading the lessons learned…</p>
        )}
      </div>
    </section>
  );
}

function NoLessons({ task }: { task: Task }) {
  const client = useQueryClient();
  const toast = useToast();
  // isPending only changes on the next render: a double click must not start two runs.
  const asking = useRef(false);
  const ask = useMutation({
    mutationFn: () =>
      createTaskRun({ throwOnError: true, path: { taskId: task.id }, body: { kind: 'lessons' } }),
    onSuccess: () => {
      toast('Claude is writing lessons learned');
    },
    onError: (error) => {
      toast(errorMessage(error, 'Couldn’t ask Claude. Try again.'));
    },
    onSettled: () => {
      asking.current = false;
      void client.invalidateQueries({ queryKey: getTaskQueryKey({ path: { taskId: task.id } }) });
    },
  });
  let line: ReactNode;
  if (task.activeRunId !== null) line = 'Claude is writing lessons learned…';
  // Nothing to reflect on if Claude never worked on it.
  else if (task.lastRunStatus === null) return null;
  else line = 'No lessons learned yet.';
  return (
    <section aria-label="Lessons learned" className={`${box} flex items-center gap-2 px-3 py-1.5`}>
      <span className="text-sm text-muted">{line}</span>
      <span className="flex-1" />
      {task.activeRunId === null && (
        <Button
          size="sm"
          variant="ghost"
          disabled={ask.isPending}
          onClick={() => {
            if (asking.current) return;
            asking.current = true;
            ask.mutate();
          }}
        >
          Ask Claude for lessons learned
        </Button>
      )}
    </section>
  );
}
