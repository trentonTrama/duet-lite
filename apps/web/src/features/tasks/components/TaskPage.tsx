import { getTaskOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Button } from '../../../components/ui/index.ts';
import { PromptButtons } from '../../prompts/index.ts';
import { useTaskUpdate } from '../hooks/useTaskUpdate.ts';
import { TaskClaudeBar } from './TaskClaudeBar.tsx';
import { TaskDescription } from './TaskDescription.tsx';
import { RelatedTodos, SubTodos } from './TaskFamily.tsx';
import { TaskLessons } from './TaskLessons.tsx';
import { TaskPlan } from './TaskPlan.tsx';
import { TaskQuestions } from './TaskQuestions.tsx';
import { TaskHeader } from './TaskHeader.tsx';
import { TaskMeta } from './TaskMeta.tsx';
import { TaskThreads } from './TaskThreads.tsx';

// A network failure has no API error in it, so this can't assume one.
const isNotFound = (error: unknown) =>
  (error as { error?: { code?: string } } | null)?.error?.code === 'not_found';

/** A TODO's page: `#/t/12`, and the addresses under it. */
export function TaskPage() {
  const { taskId } = useParams({ strict: false });
  const id = Number(taskId);
  const valid = Number.isInteger(id) && id > 0;
  const task = useQuery({
    ...getTaskOptions({ path: { taskId: id } }),
    enabled: valid,
    // A TODO that isn't there won't be there on a second try.
    retry: (count, error) => !isNotFound(error) && count < 3,
  });
  const { update } = useTaskUpdate(id);
  // Mark unread holds while you stay on the TODO, so opening it doesn't flip it straight back.
  const [keptUnread, setKeptUnread] = useState<number | null>(null);
  // Opening another TODO ends the hold, as today.
  const [shown, setShown] = useState(taskId);
  if (shown !== taskId) {
    setShown(taskId);
    setKeptUnread(null);
  }
  const unread = task.data?.isUnread === true;

  // Opening a TODO while the window has focus marks it read, as today; so does coming back to it.
  useEffect(() => {
    if (!unread || keptUnread === id) return;
    const markRead = () => {
      if (document.hasFocus()) update({ isUnread: false });
    };
    markRead();
    window.addEventListener('focus', markRead);
    return () => {
      window.removeEventListener('focus', markRead);
    };
    // `update` is new on each render; what matters is which TODO and whether it's unread.
  }, [id, unread, keptUnread]);

  const notFound = !valid || isNotFound(task.error);

  if (task.isPending && valid)
    return (
      <div className="mx-auto max-w-4xl px-8 py-6 text-sm text-muted" aria-busy>
        Loading TODO #{taskId}…
      </div>
    );
  if (!task.data)
    return (
      <div className="mx-auto max-w-4xl px-8 py-6">
        <h1 className="text-2xl">
          {notFound ? 'TODO not found' : `Couldn’t load TODO #${taskId}`}
        </h1>
        <p role="alert" className="mt-2 flex items-center gap-3 text-sm text-body">
          {notFound ? (
            <>
              There’s no TODO #{taskId}. It may have been deleted.{' '}
              <Link to="/" className="text-link underline decoration-accent-300 underline-offset-2">
                Go to your TODOs
              </Link>
            </>
          ) : (
            <>
              Something went wrong.
              <Button size="sm" onClick={() => void task.refetch()}>
                Try again
              </Button>
            </>
          )}
        </p>
      </div>
    );

  // Keyed by the TODO, so moving to another one never carries over a half-typed edit.
  return (
    <div key={task.data.id} className="mx-auto max-w-4xl px-8 py-6">
      <TaskHeader
        task={task.data}
        onMarkUnread={() => {
          setKeptUnread(id);
          update({ isUnread: true });
        }}
      />
      <TaskMeta task={task.data} />
      <TaskClaudeBar task={task.data} />
      {/* Today's "On this TODO" prompts, under the Claude bar while Claude is on. */}
      {task.data.isClaudeEnabled && (
        <div className="mt-2">
          <PromptButtons
            place="task"
            taskId={task.data.id}
            isRunning={task.data.activeRunId !== null}
          />
        </div>
      )}
      <TaskLessons task={task.data} />
      <TaskDescription task={task.data} />
      <TaskQuestions task={task.data} />
      <TaskPlan task={task.data} />
      <SubTodos task={task.data} />
      <RelatedTodos task={task.data} />
      <TaskThreads task={task.data} />
    </div>
  );
}
