import { listProjectsOptions, listTasksOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/index.ts';
import { plural } from '../ago.ts';
import { useStored } from '../hooks/useStored.ts';
import { groupTasks, isClosed, noFilters, totals, type TaskGroup } from '../taskGroups.ts';
import { TaskFilters } from './TaskFilters.tsx';
import { QuestionCount, Running, TaskRow, UnreadCount } from './TaskRow.tsx';

/** The sidebar's list of TODOs, as today: filters, then each TODO with its sub-TODOs under it. */
export function TaskList() {
  const tasks = useQuery(listTasksOptions());
  const projects = useQuery(listProjectsOptions());
  const [project, setProject] = useStored<number | 'all' | 'none'>('duet.projectFilter', 'all');
  const [rest, setRest] = useState({ status: noFilters.status, text: noFilters.text });
  const filters = { ...rest, project };
  const [folded, setFolded] = useStored<number[]>('duet.collapsed', []);
  const { taskId } = useParams({ strict: false });
  const current = taskId === undefined ? undefined : Number(taskId);

  const all = tasks.data ?? [];
  const groups = groupTasks(all, filters);
  const keys = new Map((projects.data ?? []).map((p) => [p.id, p.key]));
  // A project's key is left off while the list is filtered to it: it would say the same on every row.
  const keyOf = (id: number | null) =>
    id === null || id === filters.project ? undefined : keys.get(id);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TaskFilters
        filters={filters}
        onChange={({ project: nextProject, ...next }) => {
          setRest(next);
          if (nextProject !== project) setProject(nextProject);
        }}
        projects={projects.data ?? []}
        totals={totals(all)}
      />
      <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={tasks.isPending}>
        {tasks.isPending ? (
          <p className="p-4 text-sm text-muted">Loading TODOs…</p>
        ) : tasks.isError ? (
          <div role="alert" className="flex flex-col items-start gap-2 p-4 text-sm text-body">
            Couldn’t load your TODOs.
            <Button size="sm" variant="secondary" onClick={() => void tasks.refetch()}>
              Try again
            </Button>
          </div>
        ) : groups.length === 0 ? (
          <p className="p-4 text-sm text-muted">
            {all.length ? 'No TODOs match.' : 'No TODOs yet.'}
          </p>
        ) : (
          <ul aria-label="TODOs" className="m-0 list-none p-0">
            {groups.map((group) => (
              <Group
                key={group.root.id}
                group={group}
                open={
                  !folded.includes(group.root.id) || group.kids.some((kid) => kid.id === current)
                }
                onToggle={(open) => {
                  setFolded(
                    open ? folded.filter((id) => id !== group.root.id) : [...folded, group.root.id],
                  );
                }}
                keyOf={keyOf}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface GroupProps {
  group: TaskGroup;
  open: boolean;
  onToggle: (open: boolean) => void;
  keyOf: (projectId: number | null) => string | undefined;
}

function Group({ group, open, onToggle, keyOf }: GroupProps) {
  const { root, kids, shown } = group;
  const closed = kids.filter(isClosed).length;
  const hidden = kids.length - shown.length;
  return (
    <li className="border-b border-border">
      <TaskRow
        task={root}
        projectKey={keyOf(root.projectId)}
        isDimmed={!group.rootHit}
        activity={kids.length ? group.activity : undefined}
        hideCounts={kids.length > 0}
      />
      {kids.length > 0 && (
        <div className="-mt-1 flex flex-wrap items-center gap-2 pb-2 pl-6 text-xs text-muted">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              onToggle(!open);
            }}
            className="inline-flex items-center gap-1 rounded-sm px-1 outline-none [transition:var(--transition-control)] hover:text-strong focus-visible:ring-3 focus-visible:ring-focus"
          >
            {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            {plural(kids.length, 'sub-TODO')}
            {closed > 0 && ` · ${closed} closed`}
          </button>
          {group.kidRunning && !open && <Running />}
          {!open && group.kidQuestions > 0 && (
            <QuestionCount count={group.kidQuestions} title="Open questions in sub-TODOs" />
          )}
          {!open && group.kidUnread > 0 && (
            <UnreadCount
              count={group.kidUnread}
              title={plural(group.kidUnread, 'unread sub-TODO')}
            />
          )}
        </div>
      )}
      {open && shown.length > 0 && (
        <ul aria-label={`Sub-TODOs of #${root.id}`} className="m-0 list-none p-0 pb-1">
          {shown.map((kid) => (
            <li key={kid.id}>
              <TaskRow task={kid} projectKey={keyOf(kid.projectId)} isKid />
            </li>
          ))}
        </ul>
      )}
      {open && hidden > 0 && (
        <p className="m-0 pb-2 pl-8 text-xs text-muted">{hidden} more not shown by this filter</p>
      )}
    </li>
  );
}
