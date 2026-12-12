import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useParams,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { MemoryItemPage, MemoryPage, NewMemoryPage } from '../features/memory/index.ts';
import { NewProjectPage, ProjectPage, ProjectsPage } from '../features/projects/index.ts';
import { PromptsPage } from '../features/prompts/index.ts';
import { NewSchedulePage, SchedulePage, SchedulesPage } from '../features/schedules/index.ts';
import { ComponentsPage } from './ComponentsPage.tsx';
import { Layout } from './Layout.tsx';
import { NotFound, Page } from './Page.tsx';

const rootRoute = createRootRoute({ component: Layout, notFoundComponent: NotFound });

type Params = Partial<
  Record<
    'taskId' | 'conversationId' | 'meetingId' | 'projectId' | 'scheduleId' | 'memoryId',
    string
  >
>;

// A page that's only its title for now, until the workstream that owns it fills it in.
function page<const Path extends string>(path: Path, title: (params: Params) => ReactNode) {
  return createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: function Placeholder() {
      const params: Params = useParams({ strict: false });
      return <Page title={title(params)} />;
    },
  });
}

const todo = ({ taskId = '' }: Params) => `TODO #${taskId}`;

// Today's addresses stay as they are, since notifications and links open them: `#/t/12`,
// `#/t/12/artifacts`, `#/c`, `#/p/3`, `#/s/new`, `#/mem`. The pages that are new have plain names.
const pages = [
  // TODOs (#43, #44)
  page('/', () => 'TODOs'),
  page('/t/$taskId', todo),
  page('/t/$taskId/c/$conversationId', todo),
  page('/t/$taskId/artifacts', todo),
  page('/t/$taskId/a/$', todo),
  page('/t/$taskId/links', todo),
  page('/t/$taskId/approvals', todo),
  // Conversations and agents (#45)
  page('/conversations', () => 'Conversations'),
  page('/conversations/$conversationId', () => 'Conversation'),
  page('/agents', () => 'Agents'),
  // Calendar and meetings (#47)
  page('/c', () => 'Calendar'),
  page('/c/$meetingId', () => 'Meeting'),
  // Projects, schedules, prompts and memory (#46)
  createRoute({ getParentRoute: () => rootRoute, path: '/p', component: ProjectsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/p/new', component: NewProjectPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/p/$projectId', component: ProjectPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/s', component: SchedulesPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/s/new', component: NewSchedulePage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/s/$scheduleId', component: SchedulePage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/prompts', component: PromptsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/mem', component: MemoryPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/mem/new', component: NewMemoryPage }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/mem/$memoryId',
    component: MemoryItemPage,
    // `?edit=true` opens it in its form, as Edit in the review queue does today.
    validateSearch: (search: Record<string, unknown>): { edit?: true } =>
      search.edit === true || search.edit === 'true' ? { edit: true } : {},
  }),
  page('/settings', () => 'Settings'),
  // Every shared component, to check the look in one place.
  createRoute({ getParentRoute: () => rootRoute, path: '/ui', component: ComponentsPage }),
];

// `#/` URLs keep today's links (`#/t/12/c/…`), which notifications open.
export const router = createRouter({
  routeTree: rootRoute.addChildren(pages),
  history: createHashHistory(),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
