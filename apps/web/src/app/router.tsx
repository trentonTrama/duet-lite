import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useParams,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { AgentsPage } from '../features/agents/index.ts';
import { ConversationPage, ConversationsHome } from '../features/conversations/index.ts';
import { MemoryItemPage, MemoryPage, NewMemoryPage } from '../features/memory/index.ts';
import { PeoplePage, PersonPage } from '../features/people/index.ts';
import { NewProjectPage, ProjectPage, ProjectsPage } from '../features/projects/index.ts';
import { PromptsPage, RunPromptPage } from '../features/prompts/index.ts';
import { NewSchedulePage, SchedulePage, SchedulesPage } from '../features/schedules/index.ts';
import { SettingsPage } from '../features/settings/index.ts';
import { TaskPage } from '../features/tasks/index.ts';
import { calendarRoutes } from '../features/calendar/index.ts';
import { ComponentsPage } from './ComponentsPage.tsx';
import { TaskApprovals, TaskArtifacts, TaskLinks } from './TaskArtifacts.tsx';
import { Layout } from './Layout.tsx';
import { NotFound, Page } from './Page.tsx';

const rootRoute = createRootRoute({ component: Layout, notFoundComponent: NotFound });

type Params = Partial<
  Record<
    | 'taskId'
    | 'conversationId'
    | 'meetingId'
    | 'projectId'
    | 'scheduleId'
    | 'memoryId'
    | 'personId',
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

// A page a workstream has filled in.
function route<const Path extends string>(path: Path, component: () => ReactNode) {
  return createRoute({ getParentRoute: () => rootRoute, path, component });
}

// Today's addresses stay as they are, since notifications and links open them: `#/t/12`,
// `#/t/12/artifacts`, `#/c`, `#/p/3`, `#/s/new`, `#/mem`. The pages that are new have plain names.
const pages = [
  // TODOs (#43, #44)
  page('/', () => 'TODOs'),
  route('/t/$taskId', TaskPage),
  route('/t/$taskId/c/$conversationId', TaskPage),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/t/$taskId/artifacts',
    component: TaskArtifacts,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/t/$taskId/a/$',
    component: TaskArtifacts,
  }),
  createRoute({ getParentRoute: () => rootRoute, path: '/t/$taskId/links', component: TaskLinks }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/t/$taskId/approvals',
    component: TaskApprovals,
  }),
  // Conversations and agents (#45)
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/conversations',
    component: ConversationsHome,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/conversations/$conversationId',
    component: ConversationPage,
  }),
  createRoute({ getParentRoute: () => rootRoute, path: '/agents', component: AgentsPage }),
  // Calendar and meetings (#47)
  ...calendarRoutes(rootRoute),
  // People: who the user meets with
  createRoute({ getParentRoute: () => rootRoute, path: '/people', component: PeoplePage }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/people/$personId',
    component: PersonPage,
  }),
  // Projects, schedules, prompts and memory (#46)
  createRoute({ getParentRoute: () => rootRoute, path: '/p', component: ProjectsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/p/new', component: NewProjectPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/p/$projectId', component: ProjectPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/s', component: SchedulesPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/s/new', component: NewSchedulePage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/s/$scheduleId', component: SchedulePage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/prompts', component: PromptsPage }),
  // Where the menu bar's prompts open, as today's `#/run/1`.
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/run/$promptId',
    component: RunPromptPage,
  }),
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
  createRoute({ getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage }),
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
