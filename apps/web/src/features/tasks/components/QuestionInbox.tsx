import { listQuestionsOptions, listTasksOptions } from '@duet-lite/contract/react-query';
import type { Question, Task } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog } from '../../../components/ui/index.ts';
import { useCommand } from '../../../lib/commands.ts';
import { plural } from '../../../lib/ago.ts';
import { isClosed } from '../taskGroups.ts';
import { QuestionItem } from './QuestionItem.tsx';
import { StatusDot } from './TaskRow.tsx';

/** Open on the page it was opened on: going anywhere else, by a link in it, Back or the address, closes it. */
function useOpenHere() {
  const here = useRouterState({ select: (state) => state.location.href });
  const [openAt, setOpenAt] = useState<string | null>(null);
  const setOpen = (next: boolean) => {
    setOpenAt(next ? here : null);
  };
  return [openAt === here, setOpen] as const;
}

/** Q opens the inbox from any page, as today, whether or not the sidebar shows its button. */
export function QuestionInboxShortcut() {
  const [open, setOpen] = useOpenHere();
  useCommand('questions', () => {
    setOpen(true);
  });
  return createPortal(<QuestionInbox open={open} onOpenChange={setOpen} />, document.body);
}

/** The sidebar's "? N open questions" button, as today, with the inbox it opens. */
export function QuestionInboxButton({ count }: { count: number }) {
  const [open, setOpen] = useOpenHere();
  if (!count && !open) return null;
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="mx-2 mt-2 justify-start"
        title="Answer open questions"
        onClick={() => {
          setOpen(true);
        }}
      >
        ? {plural(count, 'open question')}
      </Button>
      {/* Outside the sidebar, whose landmark mustn't hold the dialog. */}
      {createPortal(<QuestionInbox open={open} onOpenChange={setOpen} />, document.body)}
    </>
  );
}

interface InboxGroup {
  root: Task;
  kids: number;
  /** It or one of its sub-TODOs is still open. */
  active: boolean;
  items: { question: Question; task: Task }[];
}

/** Every open question, grouped by top-level TODO, leaving out families that are all closed. */
function inboxGroups(questions: readonly Question[], tasks: readonly Task[]): InboxGroup[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const groups = new Map<number, InboxGroup>();
  for (const task of tasks) {
    const root = byId.get(task.parentId ?? task.id) ?? task;
    const group = groups.get(root.id) ?? { root, kids: 0, active: false, items: [] };
    if (task !== root) group.kids += 1;
    if (!isClosed(task)) group.active = true;
    groups.set(root.id, group);
  }
  for (const question of questions) {
    const task = byId.get(question.taskId);
    if (task) groups.get(task.parentId ?? task.id)?.items.push({ question, task });
  }
  return [...groups.values()].filter((group) => group.active && group.items.length);
}

/** Every open question on your list, as today: answer any of them without opening its TODO. */
function QuestionInbox({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const questions = useQuery({
    ...listQuestionsOptions({ query: { status: 'open' } }),
    enabled: open,
  });
  const tasks = useQuery({ ...listTasksOptions(), enabled: open });
  const groups = inboxGroups(questions.data ?? [], tasks.data ?? []);
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  const close = () => {
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Open questions"
      description={count ? `${count} across ${plural(groups.length, 'TODO')}` : undefined}
      footer={
        <>
          <span className="mr-auto text-xs text-muted">
            Answers are saved right away; Claude picks them up and carries on.
          </span>
          <Button onClick={close}>Close</Button>
        </>
      }
    >
      {questions.isError || tasks.isError ? (
        <p role="alert" className="m-0 text-sm text-danger-600">
          Couldn’t load the open questions.{' '}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void questions.refetch();
              void tasks.refetch();
            }}
          >
            Try again
          </Button>
        </p>
      ) : !questions.data || !tasks.data ? (
        <p className="m-0 text-sm text-muted">Loading the open questions…</p>
      ) : !groups.length ? (
        <p className="m-0 text-sm text-muted">No open questions. 🎉</p>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map(({ root, kids, items }) => (
            <section
              key={root.id}
              aria-label={`#${root.id} ${root.title}`}
              className="rounded-lg border border-border"
            >
              <h3 className="m-0 border-b border-border px-3 py-1.5 text-sm font-medium">
                <Link
                  to="/t/$taskId"
                  params={{ taskId: String(root.id) }}
                  className="flex items-center gap-2 text-strong outline-none hover:underline focus-visible:ring-3 focus-visible:ring-focus"
                >
                  <StatusDot status={root.status} />
                  <span className="font-mono text-2xs text-muted">#{root.id}</span>
                  {root.title}
                  {kids > 0 && (
                    <span className="font-normal text-muted">+ {plural(kids, 'sub-TODO')}</span>
                  )}
                </Link>
              </h3>
              <ul className="m-0 list-none p-0">
                {items.map(({ question, task }) => (
                  <QuestionItem
                    key={question.id}
                    question={question}
                    task={task}
                    labelled={task.id !== root.id}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}
