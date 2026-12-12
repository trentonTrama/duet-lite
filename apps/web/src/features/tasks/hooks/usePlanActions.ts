import {
  createMessage,
  createTaskConversation,
  createTaskRun,
  listTaskConversations,
  updatePlanStep,
} from '@duet-lite/contract';
import type { PlanStep, Task } from '@duet-lite/contract/types';
import {
  getTaskQueryKey,
  listTaskConversationsQueryKey,
  listTaskPlanStepsQueryKey,
} from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../../components/ui/index.ts';
import { errorMessage, refreshTaskLists } from './useTaskUpdate.ts';

/**
 * What a step's buttons hand to Claude, as today:
 * - `continue`: you did a [Me] step, so Claude carries on with the plan;
 * - `run`: do this [Claude] step now;
 * - `ready`: what a [Waiting] step waited on has happened;
 * - `ask`: just a question about the step.
 */
export type StepGo = 'continue' | 'run' | 'ready' | 'ask';

// The line each posts in the conversation, so its history shows what you did, as today.
const lines: Record<Exclude<StepGo, 'ask'>, string> = {
  continue: '✓ **Done:**',
  run: '▶ **Do this step:**',
  ready: '🔓 **Ready:**',
};
const toasts: Record<StepGo, string> = {
  continue: 'Ticked — Claude is continuing the plan',
  run: 'Claude is doing this step',
  ready: 'Claude is picking it up',
  ask: 'Asked Claude',
};

/** The message a step's button posts: its line and your notes, or just the question. */
export function stepMessage(step: PlanStep, go: StepGo, note: string) {
  if (go === 'ask') return note;
  const head = `${lines[go]} ${step.title}`;
  return note ? `${head}\n\n${note}` : head;
}

/** Ticks, re-plans and the step buttons, for one TODO. */
export function usePlanActions(task: Task) {
  const client = useQueryClient();
  const toast = useToast();
  const path = { taskId: task.id };
  const refresh = () => {
    void client.invalidateQueries({ queryKey: stepsKey });
    void client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) });
    void refreshTaskLists(client);
  };
  const stepsKey = listTaskPlanStepsQueryKey({ path });
  const onError = (error: unknown, _: unknown, context?: { before?: PlanStep[] }) => {
    if (context?.before) client.setQueryData(stepsKey, context.before);
    toast(errorMessage(error, 'Couldn’t update the plan. Try again.'));
  };
  // A tick shows at once, rather than when the list comes back, and goes back if it fails.
  const show = async (step: PlanStep, isDone: boolean) => {
    await client.cancelQueries({ queryKey: stepsKey });
    const before = client.getQueryData<PlanStep[]>(stepsKey);
    client.setQueryData(stepsKey, (all?: PlanStep[]) =>
      all?.map((one) => (one.id === step.id ? { ...one, isDone } : one)),
    );
    return { before };
  };

  // A step talks in its own conversation if it has one; otherwise in the TODO's first one, which is
  // started if there's none yet.
  const post = async (body: string, conversationId: number | null) => {
    const options = { throwOnError: true } as const;
    let target = conversationId;
    if (target === null) {
      const { data: all } = await listTaskConversations({ ...options, path });
      // The first one still in view, else the first.
      const shown = all.filter((c) => !c.isArchived);
      const pick = shown.length ? shown : all;
      target = pick.length ? Math.min(...pick.map((c) => c.id)) : null;
    }
    if (target === null) await createTaskConversation({ ...options, path, body: { body } });
    else await createMessage({ ...options, path: { conversationId: target }, body: { body } });
    void client.invalidateQueries({ queryKey: listTaskConversationsQueryKey({ path }) });
  };

  const go = useMutation({
    mutationFn: async ({ step, go, note }: { step: PlanStep; go: StepGo; note: string }) => {
      const ticks = go === 'continue' && !step.isDone;
      const planStepId = { path: { planStepId: step.id }, throwOnError: true } as const;
      if (ticks) await updatePlanStep({ ...planStepId, body: { isDone: true } });
      try {
        // Ticking your step hands the plan back to the conversation as a whole, as today.
        await post(stepMessage(step, go, note), go === 'continue' ? null : step.conversationId);
      } catch (error) {
        // Claude wasn't told: untick it, so ticking it again hands it over again.
        if (ticks)
          await updatePlanStep({ ...planStepId, body: { isDone: false } }).catch(() => null);
        throw error;
      }
      return go;
    },
    onMutate: ({ step, go }) => (go === 'continue' ? show(step, true) : {}),
    onSuccess: (done) => {
      toast(toasts[done]);
    },
    onError,
    onSettled: refresh,
  });

  const tick = useMutation({
    mutationFn: (step: PlanStep) =>
      updatePlanStep({
        throwOnError: true,
        path: { planStepId: step.id },
        body: { isDone: !step.isDone },
      }),
    onMutate: (step) => show(step, !step.isDone),
    onError,
    onSettled: refresh,
  });

  const replan = useMutation({
    mutationFn: () => createTaskRun({ throwOnError: true, path, body: { kind: 'plan' } }),
    onSuccess: () => {
      toast(task.counts.planSteps ? 'Re-planning…' : 'Planning…');
    },
    onError,
    onSettled: refresh,
  });

  // Ticking one of your own steps hands the plan back to Claude; anything else just ticks.
  const check = (step: PlanStep) => {
    if (!step.isDone && step.assignee === 'user' && task.isClaudeEnabled)
      go.mutate({ step, go: 'continue', note: '' });
    else tick.mutate(step);
  };
  const pending = (tick.isPending && tick.variables.id) || (go.isPending && go.variables.step.id);
  // For the step's own buttons, which close it once they've worked. isPending only changes on the
  // next render: a second press in the same tick must not hand the step over twice.
  const sending = useRef(false);
  const worked = (call: () => Promise<unknown>) => {
    if (sending.current) return Promise.resolve(false);
    sending.current = true;
    return call()
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        sending.current = false;
      });
  };

  return {
    check,
    tick: (step: PlanStep) => worked(() => tick.mutateAsync(step)),
    send: (step: PlanStep, which: StepGo, note: string) =>
      worked(() => go.mutateAsync({ step, go: which, note })),
    /** The step whose tick is on its way. */
    pendingStep: pending || null,
    replan,
    isBusy: go.isPending || tick.isPending || replan.isPending,
  };
}
