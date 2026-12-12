import type { PlanStep } from '@duet-lite/contract/types';
import { Link } from '@tanstack/react-router';
import { MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { Button, Checkbox, Field, Markdown, Textarea } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import type { StepGo } from '../hooks/usePlanActions.ts';

/** Who a step is for, as today's [Me], [Claude] and [Waiting]. */
export type StepKind = 'me' | 'claude' | 'waiting';
export const stepKind = (step: PlanStep): StepKind =>
  step.assignee === 'user' ? 'me' : step.waitingOn ? 'waiting' : 'claude';

const kinds: Record<StepKind, { label: string; title: string }> = {
  me: { label: 'Me', title: 'For you' },
  claude: { label: 'Claude', title: 'Claude can do this' },
  waiting: { label: 'Waiting', title: 'Claude does this once the blocker clears' },
};

// What the box under a step is for, and its main button, as today.
const box: Record<StepKind, { placeholder: string; go: StepGo; label: string }> = {
  me: {
    placeholder: 'Notes for Claude (optional) — e.g. what you decided',
    go: 'continue',
    label: 'Done — continue plan',
  },
  waiting: { placeholder: 'What changed? (optional)', go: 'ready', label: 'It’s ready — do it' },
  claude: {
    placeholder: 'Notes or a question about this step (optional)',
    go: 'run',
    label: 'Do it now',
  },
};

interface StepProps {
  step: PlanStep;
  taskId: number;
  open: boolean;
  /** Claude is working on the TODO, or a button's call is on its way. */
  busy: boolean;
  /** This step's own tick is on its way. */
  pending: boolean;
  onOpen: (open: boolean) => void;
  onCheck: () => void;
  /** Ticks or unticks it, and nothing more. */
  onTick: () => Promise<boolean>;
  /** Resolves true once it's sent, so the notes can go. */
  onGo: (go: StepGo, note: string) => Promise<boolean>;
}

/** One step of the plan: tick it, hand it to Claude, or open it for its details. */
export function PlanStepRow({
  step,
  taskId,
  open,
  busy,
  pending,
  onOpen,
  onCheck,
  onTick,
  onGo,
}: StepProps) {
  const kind = stepKind(step);
  const quick = step.isDone
    ? null
    : kind === 'claude'
      ? { go: 'run' as const, label: '▶ Do it', title: 'Have Claude do this step now' }
      : kind === 'waiting'
        ? {
            go: 'ready' as const,
            label: '🔓 Ready',
            title: 'It’s ready: have Claude do this step now',
          }
        : null;
  return (
    <li className="border-b border-border last:border-b-0">
      <div className={cn('flex items-center gap-2 px-3 py-1.5', open && 'bg-paper-1')}>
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
        <button
          type="button"
          aria-expanded={open}
          className={cn(
            'min-w-0 flex-1 cursor-pointer truncate rounded-xs text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-focus',
            step.isDone ? 'text-muted line-through' : 'text-strong',
          )}
          onClick={() => {
            onOpen(!open);
          }}
        >
          {step.title}
          {step.waitingOn && !step.isDone && (
            <span className="ml-2 text-xs text-muted">waiting on: {step.waitingOn}</span>
          )}
        </button>
        {step.conversationId !== null && (
          <MessageSquare aria-label="Has a conversation" className="size-3.5 text-muted" />
        )}
        {step.notes && (
          <span title="Has details" className="text-muted">
            ⋯
          </span>
        )}
        {quick && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            title={quick.title}
            onClick={() => void onGo(quick.go, '')}
          >
            {quick.label}
          </Button>
        )}
      </div>
      {open && (
        <StepDetails
          step={step}
          taskId={taskId}
          kind={kind}
          busy={busy}
          pending={pending}
          onClose={() => {
            onOpen(false);
          }}
          onTick={onTick}
          onGo={onGo}
        />
      )}
    </li>
  );
}

/** What you need for one step: Claude's details, its conversation, and a box for notes. */
function StepDetails({
  step,
  taskId,
  kind,
  busy,
  pending,
  onClose,
  onTick,
  onGo,
}: Omit<StepProps, 'open' | 'onOpen' | 'onCheck'> & {
  kind: StepKind;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const [needsQuestion, setNeedsQuestion] = useState(false);
  const main = box[kind];
  const tick = async () => {
    if (await onTick()) onClose();
  };
  const go = async (which: StepGo) => {
    if (which === 'ask' && !note.trim()) {
      setNeedsQuestion(true);
      return;
    }
    if (await onGo(which, note.trim())) onClose();
  };
  return (
    <div className="flex flex-col gap-2 bg-paper-1 px-3 pt-1 pb-3 pl-10">
      {step.notes ? (
        <Markdown>{step.notes}</Markdown>
      ) : (
        step.conversationId === null && (
          <p className="m-0 text-sm text-muted">No extra details for this step.</p>
        )
      )}
      {step.conversationId !== null && (
        <Link
          to="/t/$taskId/c/$conversationId"
          params={{ taskId: String(taskId), conversationId: String(step.conversationId) }}
          className="self-start text-sm text-link underline decoration-accent-300 underline-offset-2"
        >
          Open its conversation
        </Link>
      )}
      <Field label="Notes" error={needsQuestion ? 'Write a question first' : undefined}>
        <Textarea
          rows={2}
          placeholder={main.placeholder}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setNeedsQuestion(false);
          }}
          // ⌘↵ presses the main button and Esc closes, as today.
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              if (step.isDone) {
                if (!pending) void tick();
              } else if (!busy) void go(main.go);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            }
          }}
        />
      </Field>
      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void go('ask')}>
          Ask
        </Button>
        {step.isDone ? (
          // A plain tick doesn't need Claude, so it's held only while it's on its way.
          <Button size="sm" disabled={pending} onClick={() => void tick()}>
            Mark not done
          </Button>
        ) : (
          <>
            {kind === 'me' && (
              <Button size="sm" disabled={pending} onClick={() => void tick()}>
                Just tick it
              </Button>
            )}
            <Button size="sm" disabled={busy} onClick={() => void go(main.go)}>
              {main.label}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
