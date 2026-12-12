import type { Task, TaskStatus } from '@duet-lite/contract/types';

/** Today's status chips: the ones that aren't a status come first. */
export type StatusFilter = 'active' | 'unread' | 'questions' | 'all' | TaskStatus;

export interface Filters {
  status: StatusFilter;
  /** Matches the title, `#12` or the description. */
  text: string;
  /** A project's id, or every TODO, or only those in none. */
  project: number | 'all' | 'none';
}

export const noFilters: Filters = { status: 'active', text: '', project: 'all' };

/** Done and dismissed TODOs are closed: they drop off the Active list. */
export const isClosed = (task: Pick<Task, 'status'>) =>
  task.status === 'done' || task.status === 'dismissed';

const isRunning = (task: Pick<Task, 'activeRunId'>) => task.activeRunId !== null;

function matches(task: Task, { status, text, project }: Filters): boolean {
  if (
    project === 'none' ? task.projectId !== null : project !== 'all' && task.projectId !== project
  )
    return false;
  const wanted =
    status === 'all' ||
    (status === 'active'
      ? !isClosed(task)
      : status === 'unread'
        ? task.isUnread
        : status === 'questions'
          ? task.counts.openQuestions > 0
          : task.status === status);
  if (!wanted) return false;
  const query = text.trim().toLowerCase();
  return (
    !query ||
    task.title.toLowerCase().includes(query) ||
    `#${task.id}`.includes(query) ||
    task.description.toLowerCase().includes(query)
  );
}

export interface TaskGroup {
  root: Task;
  /** Its sub-TODOs, oldest first. */
  kids: Task[];
  /** The sub-TODOs the filters let through. */
  shown: Task[];
  /** Whether the top-level TODO matches, or only shows for its sub-TODOs' sake. */
  rootHit: boolean;
  /** The latest activity in the family, which orders the list. */
  activity: string;
  kidUnread: number;
  kidRunning: boolean;
  kidQuestions: number;
}

/**
 * Sub-TODOs are one level deep: each hangs off its top-level TODO, however deep its parent is. A
 * parent missing from the list (deleted, say) leaves its sub-TODO at the top.
 */
function rootOf(task: Task, byId: Map<number, Task>): Task {
  let root = task;
  for (let i = 0; root.parentId !== null && i < 20; i++) {
    const parent = byId.get(root.parentId);
    if (!parent || parent === task) break;
    root = parent;
  }
  return root;
}

/**
 * The sidebar's groups, busiest first. A group shows when its TODO or any sub-TODO matches; a parent
 * that doesn't match still shows, dimmed, so the sub-TODO keeps its context.
 */
export function groupTasks(tasks: readonly Task[], filters: Filters): TaskGroup[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const families = new Map<number, { root: Task; kids: Task[] }>();
  for (const task of tasks) {
    const root = rootOf(task, byId);
    const family = families.get(root.id) ?? { root, kids: [] };
    families.set(root.id, family);
    if (root !== task) family.kids.push(task);
  }
  const groups: TaskGroup[] = [];
  for (const { root, kids } of families.values()) {
    kids.sort((a, b) => a.id - b.id);
    const shown = kids.filter((kid) => matches(kid, filters));
    const rootHit = matches(root, filters);
    if (!rootHit && !shown.length) continue;
    groups.push({
      root,
      kids,
      shown,
      rootHit,
      activity: [root, ...kids].map((task) => task.lastActivityAt).reduce(later),
      kidUnread: kids.filter((kid) => kid.isUnread).length,
      kidRunning: kids.some(isRunning),
      kidQuestions: kids.reduce((sum, kid) => sum + kid.counts.openQuestions, 0),
    });
  }
  return groups.sort((a, b) => b.activity.localeCompare(a.activity));
}

const later = (a: string, b: string) => (a > b ? a : b);

/** For the Unread and Questions chips. */
export function totals(tasks: readonly Task[]) {
  return {
    unread: tasks.filter((task) => task.isUnread).length,
    questions: tasks.reduce((sum, task) => sum + task.counts.openQuestions, 0),
  };
}
