import type { PlanStep } from '@duet-lite/contract/types';
import { MessageSquare } from 'lucide-react';
import { Checkbox } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';

/** Who a step is for, as today's [Me], [Claude] and [Waiting]. */
export type StepKind = 'me' | 'claude' | 'waiting';
export const stepKind = (step: PlanStep): StepKind =>
  step.assignee === 'user' ? 'me' : step.waitingOn ? 'waiting' : 'claude';

const kinds: Record<StepKind, { label: string; title: string }> = {
  me: { label: 'Me', title: 'For you' },
  claude: { label: 'Claude', title: 'Claude can do this' },
  waiting: { label: 'Waiting', title: 'Claude does this once the blocker clears' },
};

interface StepProps {
  step: PlanStep;
  /** Claude is working on the TODO, or a tick is on its way. */
  busy: boolean;
  /** This step's own tick is on its way. */
  pending: boolean;
  onCheck: () => void;
}

/** One step of the plan, to tick. */
export function PlanStepRow({ step, busy, pending, onCheck }: StepProps) {
  const kind = stepKind(step);
  return (
    <li className="border-b border-border last:border-b-0">
      <div className="flex items-center gap-2 px-3 py-1.5">
        <Checkbox
          label={<span className="sr-only">{step.title}</span>}
          checked={step.isDone}
          disabled={pending || (busy && kind === 'me' && !step.isDone)}
          title={
            kind === 'me' && !step.isDone
              ? 'Mark done — Claude continues the plan'
              : step.isDone
                ? 'Mark not done'
                : 'Mark done'
          }
          onChange={onCheck}
        />
        <span
          title={kinds[kind].title}
          className={cn(
            'rounded-sm border border-border px-1 font-mono text-3xs tracking-caps uppercase',
            kind === 'me' ? 'font-medium text-strong' : 'text-muted',
          )}
        >
          {kinds[kind].label}
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-sm',
            step.isDone ? 'text-muted line-through' : 'text-strong',
          )}
        >
          {step.title}
          {step.waitingOn && !step.isDone && (
            <span className="ml-2 text-xs text-muted">waiting on: {step.waitingOn}</span>
          )}
        </span>
        {step.conversationId !== null && (
          <MessageSquare aria-label="Has a conversation" className="size-3.5 text-muted" />
        )}
        {step.notes && (
          <span title="Has details" className="text-muted">
            ⋯
          </span>
        )}
      </div>
    </li>
  );
}
