import { updateQuestion } from '@duet-lite/contract';
import { getTaskQueryKey } from '@duet-lite/contract/react-query';
import type { Question, Task } from '@duet-lite/contract/types';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useToast } from '../../../components/ui/index.ts';
import { postInTask } from './postInTask.ts';
import { errorMessage, refreshTaskLists } from './useTaskUpdate.ts';

/**
 * - `send`: answer it and have Claude carry on;
 * - `apply`: record the answer without telling Claude, who sees it next time;
 * - `dismiss`: strike it out. Claude isn't told, won't ask it again and uses its judgment.
 */
export type AnswerMode = 'send' | 'apply' | 'dismiss';

const toasts = {
  send: 'Answered — Claude is picking it up',
  apply: 'Applied — not sent to Claude',
  dismiss: 'Dismissed — Claude won’t ask it again',
};

/** How long answers to one TODO wait for the next, to reach Claude together. */
export const batchWait = 1500;
// Answers to each TODO not yet told to Claude. Every question box shares them, wherever it is.
const batches = new Map<
  number,
  { lines: string[]; timer: ReturnType<typeof setTimeout>; send: () => void }
>();

/** What Claude is told for one or more answers, as today's thread shows them. */
const answersMessage = (lines: string[]) => lines.join('\n\n');
const answerLine = (question: Question, answer: string) =>
  `❓ ${question.text}\n\n**Answer:** ${answer}`;

// Answers given in quick succession go to Claude as one message, as today.
function tellClaude(
  client: QueryClient,
  taskId: number,
  line: string,
  onError: (e: unknown) => void,
) {
  const batch = batches.get(taskId);
  if (batch) clearTimeout(batch.timer);
  const lines = [...(batch?.lines ?? []), line];
  const send = () => {
    batches.delete(taskId);
    postInTask(client, taskId, answersMessage(lines)).catch(onError);
  };
  batches.set(taskId, { lines, timer: setTimeout(send, batchWait), send });
}

// The answers are already saved: a page closing or reloading mid-wait still tells Claude.
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => {
    for (const batch of batches.values()) {
      clearTimeout(batch.timer);
      batch.send();
    }
  });

/** Answers, applies or dismisses a TODO's open questions. */
export function useQuestionAnswer() {
  const client = useQueryClient();
  const toast = useToast();
  const sending = useRef(false);
  const onError = (error: unknown) => {
    toast(errorMessage(error, 'Couldn’t save the answer. Try again.'));
  };
  const mutation = useMutation({
    mutationFn: async ({
      question,
      task,
      mode,
      answer,
    }: {
      question: Question;
      task: Task;
      mode: AnswerMode;
      answer: string;
    }) => {
      await updateQuestion({
        throwOnError: true,
        path: { questionId: question.id },
        body: mode === 'dismiss' ? { status: 'dismissed' } : { status: 'answered', answer },
      });
      const tells = mode === 'send' && task.isClaudeEnabled;
      if (tells)
        tellClaude(client, task.id, answerLine(question, answer), (error) => {
          toast(errorMessage(error, 'Your answer is saved, but Claude couldn’t be told.'));
        });
      return tells || mode !== 'send' ? toasts[mode] : 'Answered';
    },
    onSuccess: (message) => {
      toast(message);
    },
    onError,
    onSettled: (_, __, { task }) => {
      // Every list of questions, which the family panel and the inbox read, and the counts.
      void client.invalidateQueries({
        predicate: (query) =>
          /^list\w*questions$/i.test(String((query.queryKey[0] as { _id?: unknown })._id)),
      });
      void client.invalidateQueries({ queryKey: getTaskQueryKey({ path: { taskId: task.id } }) });
      void refreshTaskLists(client);
    },
  });

  return {
    isPending: mutation.isPending,
    /** Resolves true once it's saved, so the box can be cleared. A second press meanwhile does nothing. */
    answer: async (question: Question, task: Task, mode: AnswerMode, answer = '') => {
      if (sending.current) return false;
      sending.current = true;
      try {
        await mutation.mutateAsync({ question, task, mode, answer });
        return true;
      } catch {
        return false;
      } finally {
        sending.current = false;
      }
    },
  };
}
