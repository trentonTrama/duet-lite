import { listQuestionsOptions, listTasksOptions } from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/index.ts';
import { QuestionItem } from './QuestionItem.tsx';

/**
 * Every open question in this TODO's family (its top-level TODO and all the sub-TODOs), as today:
 * this TODO's first, then the others, with where they're from. Hidden when there are none.
 */
export function TaskQuestions({ task }: { task: Task }) {
  const questions = useQuery(listQuestionsOptions({ query: { status: 'open' } }));
  const tasks = useQuery(listTasksOptions());
  if (questions.isError && !questions.data)
    return (
      <p role="alert" className="mt-4 text-sm text-danger-600">
        Couldn’t load the open questions.{' '}
        <Button size="sm" variant="ghost" onClick={() => void questions.refetch()}>
          Try again
        </Button>
      </p>
    );
  if (!questions.data) return null;

  const root = task.parentId ?? task.id;
  // Until the TODO list is in, just this TODO's own.
  const family = new Map<number, Task>([[task.id, task]]);
  for (const one of tasks.data ?? [])
    if (one.id !== task.id && (one.id === root || one.parentId === root)) family.set(one.id, one);
  const open = questions.data.filter((question) => family.has(question.taskId));
  const mine = open.filter((question) => question.taskId === task.id);
  const others = open.filter((question) => question.taskId !== task.id);
  if (!open.length) return null;
  const where =
    family.size > 1
      ? task.parentId === null
        ? ' · with its sub-TODOs'
        : ' · with its parent and sibling sub-TODOs'
      : '';

  return (
    <section aria-label="Open questions" className="mt-4 rounded-lg border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        <h2 className="m-0 text-sm font-medium text-strong">Open questions</h2>
        <span className="rounded-full border border-border px-2 font-mono text-2xs font-medium text-strong">
          {open.length}
        </span>
        <span className="text-xs text-muted">{where}</span>
      </div>
      <ul className="m-0 list-none p-0">
        {mine.map((question) => (
          <QuestionItem key={question.id} question={question} task={task} />
        ))}
      </ul>
      {others.length > 0 && (
        <>
          {mine.length > 0 && (
            <h3 className="m-0 border-t border-border px-3 pt-2 text-xs font-normal text-muted">
              From related TODOs
            </h3>
          )}
          <ul className="m-0 list-none p-0">
            {others.map((question) => {
              const from = family.get(question.taskId);
              return (
                from && <QuestionItem key={question.id} question={question} task={from} labelled />
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
