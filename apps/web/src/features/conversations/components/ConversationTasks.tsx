import { listConversationTasksOptions } from '@duet-lite/contract/react-query';
import { taskStatusLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Badge, Button } from '../../../components/ui/index.ts';

/**
 * The TODOs that came out of a conversation, such as one an agent added when asked. They stay
 * when the conversation is deleted, so each links to its own page.
 */
export function ConversationTasks({ conversationId }: { conversationId: number }) {
  const tasks = useQuery(listConversationTasksOptions({ path: { conversationId } }));
  return (
    <section aria-labelledby="conversation-tasks" className="mb-6">
      <h2
        id="conversation-tasks"
        className="mb-2 font-mono text-2xs tracking-caps text-muted uppercase"
      >
        TODOs from it
      </h2>
      {tasks.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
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
        <p className="text-sm text-muted">None yet. Ask an agent to turn something into a TODO.</p>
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
