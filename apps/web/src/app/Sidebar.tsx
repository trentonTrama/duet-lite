import { Link, useLocation } from '@tanstack/react-router';
import type { ComponentType } from 'react';
import { MeetingList } from '../features/calendar/index.ts';
import { ConversationList } from '../features/conversations/index.ts';
import { MemoryList, ReviewCount } from '../features/memory/index.ts';
import { PeopleList } from '../features/people/index.ts';
import { ProjectList } from '../features/projects/index.ts';
import { ScheduleList } from '../features/schedules/index.ts';
import { TaskList } from '../features/tasks/index.ts';

// Today's sections, in today's order and words, with Conversations, which are new, after TODOs, and
// People, also new, after the calendar they come from.
// Each owns its own address and the ones under it; Tasks owns a TODO's pages too.
const sections = [
  { to: '/', label: 'Tasks', under: '/t/' },
  { to: '/conversations', label: 'Conversations', under: '/conversations/' },
  { to: '/c', label: 'Calendar', under: '/c/' },
  { to: '/people', label: 'People', under: '/people/' },
  { to: '/p', label: 'Projects', under: '/p/' },
  { to: '/s', label: 'Scheduled', under: '/s/' },
  { to: '/mem', label: 'Memory', under: '/mem/', Count: ReviewCount },
] as const satisfies { to: string; label: string; under: string; Count?: ComponentType }[];

// Each section's list, by the section's `to`. A workstream adds its own line here.
const lists: Partial<Record<(typeof sections)[number]['to'], ComponentType>> = {
  '/conversations': ConversationList,
  '/p': ProjectList,
  '/s': ScheduleList,
  '/mem': MemoryList,
  '/c': MeetingList,
  '/people': PeopleList,
};

/**
 * Down the left, as today: the sections, then the section's list, which each workstream adds.
 * The current section is marked in ink, not vermilion, which is kept for the view's main action.
 */
export function Sidebar() {
  const { pathname } = useLocation();
  const current = sections.find(({ to, under }) => pathname === to || pathname.startsWith(under));
  const List = current && lists[current.to];
  return (
    <aside className="flex min-h-0 flex-col border-r border-border bg-paper-1">
      <nav aria-label="Sections" className="flex flex-wrap border-b border-border px-1">
        {sections.map(({ to, label, under, ...rest }) => (
          <Link
            key={to}
            to={to}
            aria-current={pathname === to || pathname.startsWith(under) ? 'page' : undefined}
            className="-mb-px flex-1 border-b-2 border-transparent px-2 py-2 text-center text-sm font-medium whitespace-nowrap text-muted outline-none [transition:var(--transition-control)] hover:text-strong focus-visible:ring-3 focus-visible:ring-focus aria-[current=page]:border-ink-900 aria-[current=page]:text-strong"
          >
            {label}
            {/* Today's count beside a section, such as memories to review. */}
            {'Count' in rest && <rest.Count />}
          </Link>
        ))}
      </nav>
      {/* The section's list: TODOs, conversations, projects and so on. */}
      {/* TODOs lay out their own filters and scrolling; the other lists scroll here. */}
      {current?.to === '/' ? (
        <TaskList />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">{List && <List />}</div>
      )}
    </aside>
  );
}
