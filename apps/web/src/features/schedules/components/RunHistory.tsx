import { listScheduleRunsOptions, listScheduleTasksOptions } from '@duet-lite/contract/react-query';
import type { Run, Task } from '@duet-lite/contract/types';
import { runStatusLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Badge, LoadError, Loading } from '../../../components/ui/index.ts';
import { formatWhen } from '../../../lib/format.ts';

/** A schedule's runs, newest first, each linking to what it made or posted into, as today. */
export function RunHistory({ scheduleId }: { scheduleId: number }) {
  const path = { scheduleId };
  const runs = useQuery(listScheduleRunsOptions({ path }));
  // Only for the titles of the TODOs it made: a run on any other TODO, or if these don't load,
  // shows the TODO's number instead.
  const tasks = useQuery(listScheduleTasksOptions({ path }));
  return (
    <section aria-labelledby="run-history" className="mt-8">
      <h2 id="run-history" className="text-lg">
        Run history
      </h2>
      {runs.isPending || tasks.isPending ? (
        <Loading>Loading the runs…</Loading>
      ) : runs.isError ? (
        <LoadError
          error={runs.error}
          what="Couldn’t load the runs."
          onRetry={() => void runs.refetch()}
        />
      ) : runs.data.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No runs yet. Use Run now to try it.</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-border-subtle rounded-lg border border-border-subtle bg-card">
          {runs.data.map((run) => (
            <li key={run.id}>
              <RunRow run={run} tasks={tasks.data ?? []} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RunRow({ run, tasks }: { run: Run; tasks: Task[] }) {
  const look = runStatusLook[run.status];
  const title = tasks.find(({ id }) => id === run.taskId)?.title;
  const row = 'flex items-center gap-3 px-3 py-2 text-sm';
  const cells = (
    <>
      <span className="w-44 shrink-0 font-mono text-2xs text-muted">
        {formatWhen(run.createdAt)}
      </span>
      <span className="w-20 shrink-0 font-mono text-2xs tracking-caps text-muted uppercase">
        {run.trigger}
      </span>
      <Badge tone={look.tone} dot={look.dot}>
        {look.label}
      </Badge>
      <span className="min-w-0 flex-1 truncate">
        {run.error ? (
          <span className="text-danger-600">Failed: {run.error}</span>
        ) : run.taskId !== null ? (
          <span className="text-strong">
            {title ? `#${run.taskId} ${title}` : `TODO #${run.taskId}`}
          </span>
        ) : run.conversationId !== null ? (
          <span className="text-strong">Posted in the conversation</span>
        ) : null}
      </span>
    </>
  );
  const link = 'outline-none hover:bg-paper-1 focus-visible:ring-3 focus-visible:ring-focus';
  if (run.taskId !== null)
    return run.conversationId === null ? (
      <Link to="/t/$taskId" params={{ taskId: String(run.taskId) }} className={`${row} ${link}`}>
        {cells}
      </Link>
    ) : (
      <Link
        to="/t/$taskId/c/$conversationId"
        params={{ taskId: String(run.taskId), conversationId: String(run.conversationId) }}
        className={`${row} ${link}`}
      >
        {cells}
      </Link>
    );
  if (run.conversationId !== null)
    return (
      <Link
        to="/conversations/$conversationId"
        params={{ conversationId: String(run.conversationId) }}
        className={`${row} ${link}`}
      >
        {cells}
      </Link>
    );
  return <div className={row}>{cells}</div>;
}
