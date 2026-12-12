import {
  listConversationTasksOptions,
  listConversationTasksQueryKey,
} from '@duet-lite/contract/react-query';
import { taskStatusLook } from '@duet-lite/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useMessages } from '../hooks/useThread.ts';

/**
 * The TODOs that came out of a conversation, such as one an agent added when asked. They stay
 * when the conversation is deleted, so each links to its own page.
 */
export function ConversationTasks({ conversationId }: { conversationId: number }) {
  const tasks = useQuery(listConversationTasksOptions({ path: { conversationId } }));
  useRefreshOnReply(conversationId);
  return (
    <section aria-labelledby="conversation-tasks" className="mb-6">
      <h2
        id="conversation-tasks"
        className="mb-2 font-mono text-2xs tracking-caps text-muted uppercase"
      >
        TODOs from it
      </h2>
      {tasks.isPending ? (
        <p className="text-sm text-muted">Loading its TODOs…</p>
      ) : tasks.isError ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-danger-600">
          Couldn’t load its TODOs.
          <Button
            size="sm"
            onClick={() => {
              void tasks.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : tasks.data.length === 0 ? (
        <p className="text-sm text-muted">None yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {tasks.data.map((task) => {
            const look = taskStatusLook[task.status];
            return (
              <li key={task.id} className="flex items-center gap-3">
                <Link
                  to="/t/$taskId"
                  params={{ taskId: String(task.id) }}
                  className="min-w-0 truncate text-sm text-link underline decoration-accent-300 underline-offset-2"
                >
                  {task.title}
                </Link>
                <Badge tone={look.tone} dot={look.dot}>
                  {look.label}
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * An agent says so when it adds a TODO, and a task's own live event may not name the
 * conversation it came from, so a new message is also a reason to read the list again.
 */
function useRefreshOnReply(conversationId: number) {
  const queryClient = useQueryClient();
  const count = useMessages(conversationId).data?.length;
  const seen = useRef(count);
  useEffect(() => {
    if (count === undefined || seen.current === count) return;
    const first = seen.current === undefined;
    seen.current = count;
    if (!first)
      void queryClient.invalidateQueries({
        queryKey: listConversationTasksQueryKey({ path: { conversationId } }),
      });
  }, [count, conversationId, queryClient]);
}
