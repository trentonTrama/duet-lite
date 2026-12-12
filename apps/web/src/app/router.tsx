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
import { TaskPage } from '../features/tasks/index.ts';
import { ComponentsPage } from './ComponentsPage.tsx';
import { TaskApprovals, TaskArtifacts, TaskLinks } from './TaskArtifacts.tsx';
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
  page('/c', () => 'Calendar'),
  page('/c/$meetingId', () => 'Meeting'),
  // Projects, schedules, prompts and memory (#46)
  page('/p', () => 'Projects'),
  page('/p/new', () => 'New project'),
  page('/p/$projectId', () => 'Project'),
  page('/s', () => 'Scheduled'),
  page('/s/new', () => 'New schedule'),
  page('/s/$scheduleId', () => 'Schedule'),
  page('/prompts', () => 'Prompts'),
  page('/mem', () => 'Memory'),
  page('/mem/new', () => 'New memory'),
  page('/mem/$memoryId', () => 'Memory'),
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
