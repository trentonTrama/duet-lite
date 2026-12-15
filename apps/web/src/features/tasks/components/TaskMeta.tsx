import { getTaskOptions, listProjectsOptions } from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Select } from '../../../components/ui/index.ts';
import { ago } from '../../../lib/ago.ts';
import { useTaskUpdate } from '../hooks/useTaskUpdate.ts';

const link =
  'text-link underline decoration-accent-300 underline-offset-2 hover:decoration-current';

/** Under the title, as today: the project, where it came from, when, and Claude's folder. */
export function TaskMeta({ task }: { task: Task }) {
  const { update } = useTaskUpdate(task.id);
  const projects = useQuery(listProjectsOptions()).data ?? [];
  const parent = useQuery({
    ...getTaskOptions({ path: { taskId: task.parentId ?? 0 } }),
    enabled: task.parentId !== null,
  }).data;
  // Done projects drop out of the picker, unless it's this TODO's.
  const pickable = projects.filter((p) => p.status !== 'done' || p.id === task.projectId);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      <Select
        size="sm"
        aria-label="Project"
        value={task.projectId ?? ''}
        onChange={(event) => {
          update({ projectId: event.target.value ? Number(event.target.value) : null });
        }}
      >
        <option value="">No project</option>
        {pickable.map((p) => (
          <option key={p.id} value={p.id}>
            {p.key} · {p.title}
          </option>
        ))}
      </Select>
      {task.parentId !== null && (
        <Link to="/t/$taskId" params={{ taskId: String(task.parentId) }} className={link}>
          ↳ sub-TODO of #{task.parentId}
          {parent ? ` ${parent.title}` : ''}
        </Link>
      )}
      {task.scheduleId !== null && (
        <Link to="/s/$scheduleId" params={{ scheduleId: String(task.scheduleId) }} className={link}>
          Scheduled run
        </Link>
      )}
      {task.conversationId !== null && (
        <Link
          to="/conversations/$conversationId"
          params={{ conversationId: String(task.conversationId) }}
          className={link}
        >
          From a conversation
        </Link>
      )}
      <span>opened {ago(task.createdAt)}</span>
      <span>updated {ago(task.updatedAt)}</span>
      <code className="font-mono text-2xs">{task.cwd}/</code>
    </div>
  );
}
