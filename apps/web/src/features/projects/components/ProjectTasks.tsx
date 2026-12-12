import { listProjectTasksOptions } from '@duet-lite/contract/react-query';
import type { Project, Task } from '@duet-lite/contract/types';
import { taskStatusLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Badge, LoadError, Loading } from '../../../components/ui/index.ts';

const isClosed = (task: Task) => task.status === 'done' || task.status === 'dismissed';
const latestFirst = (a: Task, b: Task) => b.lastActivityAt.localeCompare(a.lastActivityAt);

/** The project's TODOs, as today: open ones, then done and dismissed ones folded away. */
export function ProjectTasks({ project }: { project: Project }) {
  const tasks = useQuery(listProjectTasksOptions({ path: { projectId: project.id } }));
  if (tasks.isPending) return <Loading>Loading the TODOs…</Loading>;
  if (tasks.isError)
    return (
      <LoadError
        error={tasks.error}
        what="Couldn’t load the TODOs."
        onRetry={() => void tasks.refetch()}
      />
    );
  const sorted = tasks.data.slice().sort(latestFirst);
  const open = sorted.filter((task) => !isClosed(task));
  const closed = sorted.filter(isClosed);
  return (
    <>
      <h2 className="mt-8 flex items-baseline gap-2 text-lg">
        Open <span className="font-mono text-sm text-muted">{open.length}</span>
      </h2>
      {open.length ? (
        <TaskList tasks={open} />
      ) : (
        <p className="mt-2 text-sm text-muted">Nothing open.</p>
      )}
      {closed.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-focus">
            <h2 className="inline-flex items-baseline gap-2 text-lg">
              Done &amp; dismissed{' '}
              <span className="font-mono text-sm text-muted">{closed.length}</span>
            </h2>
          </summary>
          <TaskList tasks={closed} />
        </details>
      )}
    </>
  );
}

// A plain row for now. The TODO list's own row (#43) takes its place once that's merged.
function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <ul className="mt-2 flex flex-col divide-y divide-border-subtle rounded-lg border border-border-subtle bg-card">
      {tasks.map((task) => {
        const look = taskStatusLook[task.status];
        return (
          <li key={task.id}>
            <Link
              to="/t/$taskId"
              params={{ taskId: String(task.id) }}
              className="flex items-center gap-3 px-3 py-2 text-sm outline-none hover:bg-paper-1 focus-visible:ring-3 focus-visible:ring-focus"
            >
              <span className="font-mono text-2xs text-muted">#{task.id}</span>
              <span
                className={`min-w-0 flex-1 truncate text-strong ${task.isUnread ? 'font-semibold' : ''}`}
              >
                {task.title}
                {task.isUnread && <span className="sr-only"> (unread)</span>}
              </span>
              <Badge tone={look.tone} dot={look.dot}>
                {look.label}
              </Badge>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
