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
import { useToast } from '../../../components/ui/index.ts';
import { errorMessage, refreshTaskLists } from './useTaskUpdate.ts';

/**
 * What a step's buttons hand to Claude, as today:
 * - `continue`: you did a [Me] step, so Claude carries on with the plan;
 * - `run`: do this [Claude] step now;
 * - `ready`: what a [Waiting] step waited on has happened;
 * - `ask`: just a question about the step.
 */
type StepGo = 'continue' | 'run' | 'ready' | 'ask';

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
    void client.invalidateQueries({ queryKey: listTaskPlanStepsQueryKey({ path }) });
    void client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) });
    void refreshTaskLists(client);
  };
  const onError = (error: unknown) => {
    toast(errorMessage(error, 'Couldn’t update the plan. Try again.'));
  };

  // A step talks in its own conversation if it has one; otherwise in the TODO's first one, which is
  // started if there's none yet.
  const post = async (body: string, conversationId: number | null) => {
    const options = { throwOnError: true } as const;
    let target = conversationId;
    if (target === null) {
      const { data: all } = await listTaskConversations({ ...options, path });
      target = all.length ? Math.min(...all.map((c) => c.id)) : null;
    }
    if (target === null) await createTaskConversation({ ...options, path, body: { body } });
    else await createMessage({ ...options, path: { conversationId: target }, body: { body } });
    void client.invalidateQueries({ queryKey: listTaskConversationsQueryKey({ path }) });
  };

  const go = useMutation({
    mutationFn: async ({ step, go, note }: { step: PlanStep; go: StepGo; note: string }) => {
      if (go === 'continue' && !step.isDone)
        await updatePlanStep({
          throwOnError: true,
          path: { planStepId: step.id },
          body: { isDone: true },
        });
      // Ticking your step hands the plan back to the conversation as a whole, as today.
      await post(stepMessage(step, go, note), go === 'continue' ? null : step.conversationId);
      return go;
    },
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
  return {
    check,
    replan,
    isBusy: go.isPending || tick.isPending || replan.isPending,
  };
}
