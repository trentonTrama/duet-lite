import { listProjectsOptions, listTasksOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/index.ts';
import { useCommand } from '../../../lib/commands.ts';
import { plural } from '../../../lib/ago.ts';
import { useNow } from '../hooks/useNow.ts';
import { useStored } from '../hooks/useStored.ts';
import { groupTasks, isClosed, noFilters, totals, type TaskGroup } from '../taskGroups.ts';
import { QuestionInboxButton } from './QuestionInbox.tsx';
import { TaskFilters } from './TaskFilters.tsx';
import { QuestionCount, Running, TaskRow, UnreadCount } from './TaskRow.tsx';

/** The sidebar's list of TODOs, as today: filters, then each TODO with its sub-TODOs under it. */
export function TaskList() {
  const tasks = useQuery(listTasksOptions());
  const projects = useQuery(listProjectsOptions());
  const [stored, setProject] = useStored<number | 'all' | 'none'>('duet.projectFilter', 'all');
  // A project that's gone would filter to nothing while the picker reads All projects.
  const project =
    typeof stored === 'number' && projects.data && !projects.data.some((p) => p.id === stored)
      ? 'all'
      : stored;
  useNow();
  const [rest, setRest] = useState({ status: noFilters.status, text: noFilters.text });
  const filters = { ...rest, project };
  const [folded, setFoldedAll] = useStored<number[]>('duet.collapsed', []);
  // Only folds of TODOs that still exist are kept.
  const setFolded = (ids: number[]) => {
    const known = new Set(tasks.data?.map((task) => task.id));
    setFoldedAll(ids.filter((id) => known.has(id)));
  };
  const { taskId } = useParams({ strict: false });
  const current = taskId === undefined ? undefined : Number(taskId);

  const all = tasks.data ?? [];
  const groups = groupTasks(all, filters);
  const keys = new Map((projects.data ?? []).map((p) => [p.id, p.key]));
  // A project's key is left off while the list is filtered to it: it would say the same on every row.
  const keyOf = (id: number | null) =>
    id === null || id === filters.project ? undefined : keys.get(id);

  // J and K move down and up the list as it's shown, from the first TODO if none is open.
  const navigate = useNavigate();
  const list = useRef<HTMLUListElement>(null);
  const shown = groups.flatMap((group) => [
    group.root,
    ...(folded.includes(group.root.id)
      ? group.shown.filter((kid) => kid.id === current)
      : group.shown),
  ]);
  const step = (by: number) => () => {
    if (!shown.length) return;
    const at = shown.findIndex((task) => task.id === current);
    const next = shown[at < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, at + by))];
    if (!next || next.id === current) return;
    void navigate({ to: '/t/$taskId', params: { taskId: String(next.id) } });
  };
  // The open TODO's row stays in sight, once it's drawn as the current one.
  useEffect(() => {
    list.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  useCommand('next-task', step(1));
  useCommand('previous-task', step(-1));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <QuestionInboxButton count={totals(all).questions} />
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
        ) : !tasks.data ? (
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
          <ul ref={list} aria-label="TODOs" className="m-0 list-none p-0">
            {groups.map((group) => (
              <Group
                key={group.root.id}
                group={group}
                open={!folded.includes(group.root.id)}
                current={current}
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
  /** The open TODO's id. If it's a sub-TODO here, it stays in view even when folded. */
  current: number | undefined;
  onToggle: (open: boolean) => void;
  keyOf: (projectId: number | null) => string | undefined;
}

function Group({ group, open, current, onToggle, keyOf }: GroupProps) {
  const { root, kids } = group;
  // Folded, only the open sub-TODO stays, so you don't lose your place.
  const shown = open ? group.shown : group.shown.filter((kid) => kid.id === current);
  const closed = kids.filter(isClosed).length;
  const hidden = kids.length - group.shown.length;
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
      {shown.length > 0 && (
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
