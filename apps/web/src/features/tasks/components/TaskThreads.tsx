import {
  createTaskConversationMutation,
  getTaskQueryKey,
  listTaskConversationsOptions,
  listTaskConversationsQueryKey,
} from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useToast } from '../../../components/ui/index.ts';
import { MessageBox, Threads, type MessageKind } from '../../conversations/index.ts';

/** A TODO's threads. A `#/t/12/c/5` link opens the one it points to. */
export function TaskThreads({ task }: { task: Task }) {
  const conversations = useQuery(listTaskConversationsOptions({ path: { taskId: task.id } }));
  const { conversationId } = useParams({ strict: false });
  const linked = Number(conversationId);
  return (
    <div className="mt-6">
      <Threads
        id="task-thread"
        title="Thread"
        conversations={conversations}
        linked={Number.isInteger(linked) ? linked : undefined}
        claude={task.isClaudeEnabled}
        newThread={(onStarted) => <NewThread task={task} onStarted={onStarted} />}
      />
    </div>
  );
}

/** The box at the bottom: it starts a new thread, which Claude answers in. */
function NewThread({ task, onStarted }: { task: Task; onStarted: (id: number) => void }) {
  const path = { taskId: task.id };
  const client = useQueryClient();
  const toast = useToast();
  const start = useMutation({
    ...createTaskConversationMutation(),
    onSuccess: (conversation) => {
      onStarted(conversation.id);
      return Promise.all([
        client.invalidateQueries({ queryKey: listTaskConversationsQueryKey({ path }) }),
        client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) }),
      ]);
    },
    onError: () => {
      toast('Couldn’t start the thread. Your message is still there.');
    },
  });
  const send = (body: string, kind: MessageKind) =>
    start.mutateAsync({ path, body: { body, ...(kind !== 'message' && { kind }) } }).then(
      () => true,
      () => false,
    );
  return (
    <MessageBox
      send={send}
      isSending={start.isPending}
      label="New thread"
      claude={task.isClaudeEnabled}
      placeholder="Start a new thread with Claude…"
    />
  );
}
