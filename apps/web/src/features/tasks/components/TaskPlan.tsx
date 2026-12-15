import { listTaskPlanStepsOptions } from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/index.ts';
import { ago, plural } from '../../../lib/ago.ts';
import { TaskDocumentChips } from '../../artifacts/index.ts';
import { usePlanActions } from '../hooks/usePlanActions.ts';
import { useNow } from '../hooks/useNow.ts';
import { useStored } from '../hooks/useStored.ts';
import { PlanStepRow, stepKind } from './PlanStep.tsx';
import { Running } from './TaskRow.tsx';

const chip = 'rounded-full border border-border px-2 font-mono text-2xs';

/**
 * The action plan, pinned on the TODO's page as today: its progress, what's for you and what's
 * waiting, and each step to tick, hand to Claude or open. Re-plan has Claude write it again.
 */
export function TaskPlan({ task }: { task: Task }) {
  const steps = useQuery(listTaskPlanStepsOptions({ path: { taskId: task.id } }));
  const actions = usePlanActions(task);
  const [expanded, setExpanded] = useStored('duet.planOpen', true);
  const [focus, setFocus] = useState<number | null>(null);
  const now = useNow();
  const running = task.activeRunId !== null;
  const busy = running || actions.isBusy;
  const list = [...(steps.data ?? [])].sort((a, b) => a.position - b.position);

  const replan = (
    <Button
      size="sm"
      variant="ghost"
      disabled={busy}
      title={`Ask Claude to review this TODO and ${list.length ? 'update' : 'write'} its action plan`}
      onClick={() => {
        actions.replan.mutate();
      }}
    >
      {list.length ? 'Re-plan' : 'Plan it'}
    </Button>
  );

  // Under the heading, so folding the plan doesn't hide what it made.
  const documents = (
    <TaskDocumentChips
      taskId={task.id}
      className="border-b border-border px-3 py-1.5 last:border-b-0"
    />
  );

  if (steps.isPending) return <p className="mt-4 text-sm text-muted">Loading the plan…</p>;
  if (steps.isError && !steps.data)
    return (
      <p role="alert" className="mt-4 text-sm text-danger-600">
        Couldn’t load the plan.{' '}
        <Button size="sm" variant="ghost" onClick={() => void steps.refetch()}>
          Try again
        </Button>
      </p>
    );
  if (!list.length)
    return (
      <section aria-label="Action plan" className="mt-4 rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 px-3 py-1.5">
          <span className="text-sm text-muted">
            {running ? 'Claude is working out a plan…' : 'No action plan yet.'}
          </span>
          <span className="flex-1" />
          {replan}
        </div>
        {documents}
      </section>
    );

  const done = list.filter((step) => step.isDone).length;
  const open = list.filter((step) => !step.isDone);
  const mine = open.filter((step) => stepKind(step) === 'me').length;
  const waiting = open.filter((step) => stepKind(step) === 'waiting').length;
  const questions = task.counts.openQuestions;
  const updated = list.reduce((last, step) => (step.updatedAt > last ? step.updatedAt : last), '');
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <section aria-label="Action plan" className="mt-4 rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <h2 className="m-0 text-sm font-medium text-strong">
          <button
            type="button"
            aria-expanded={expanded}
            className="flex cursor-pointer items-center gap-1 rounded-xs outline-none focus-visible:ring-3 focus-visible:ring-focus"
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            <Chevron aria-hidden className="size-4 text-muted" />
            Action plan
          </button>
        </h2>
        <span className="font-mono text-2xs text-muted">
          {done}/{list.length} done
        </span>
        {mine > 0 && <span className={`${chip} font-medium text-strong`}>{mine} for you</span>}
        {waiting > 0 && <span className={`${chip} text-muted`}>{waiting} waiting</span>}
        {questions > 0 && (
          <span className={`${chip} text-muted`}>{plural(questions, 'question', 'questions')}</span>
        )}
        {running ? (
          <Running>Claude is on it…</Running>
        ) : (
          <span className="text-xs text-muted">updated {ago(updated, now)}</span>
        )}
        <span className="flex-1" />
        {replan}
      </div>
      {documents}
      {expanded && (
        <>
          <ul className="m-0 list-none p-0">
            {list.map((step) => (
              <PlanStepRow
                key={step.id}
                step={step}
                taskId={task.id}
                open={focus === step.id}
                busy={busy}
                pending={actions.pendingStep === step.id}
                onOpen={(next) => {
                  setFocus(next ? step.id : null);
                }}
                onCheck={() => {
                  actions.check(step);
                }}
                onTick={() => actions.tick(step)}
                onGo={(go, note) => actions.send(step, go, note)}
              />
            ))}
          </ul>
          <p className="m-0 border-t border-border px-3 py-1.5 text-xs text-muted">
            Tick your steps and Claude carries on · click a step for its details · ▶ Do it / 🔓
            Ready hand a step to Claude
          </p>
        </>
      )}
    </section>
  );
}
