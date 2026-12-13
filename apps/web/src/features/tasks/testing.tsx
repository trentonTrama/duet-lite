// What the TODO tests share: sample data and a way to render with the app's router and queries.
import type { Task } from '@duet-lite/contract/types';
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ToastProvider } from '../../components/ui/index.ts';

// jsdom has `<dialog>` but not its modal methods: these do what the browser does to `open`.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute('open');
};
// Nor layout, so nothing to scroll: the list keeps the open TODO in sight.
Element.prototype.scrollIntoView = () => undefined;

export function task(id: number, fields: Partial<Task> = {}): Task {
  return {
    id,
    title: `TODO ${id}`,
    description: '',
    status: 'open',
    isClaudeEnabled: true,
    cwd: '/work',
    parentId: null,
    projectId: null,
    conversationId: null,
    isTitlePending: false,
    scheduleId: null,
    promptId: null,
    isUnread: false,
    snippet: null,
    activeRunId: null,
    lastRunStatus: null,
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
    lastActivityAt: '2026-12-01T09:00:00Z',
    ...fields,
    counts: {
      conversations: 0,
      unreadConversations: 0,
      documents: 0,
      planSteps: 0,
      planStepsDone: 0,
      openQuestions: 0,
      pendingApprovals: 0,
      ...fields.counts,
    },
  };
}

/**
 * Renders `ui` at `path` with the answers given already in the cache, so nothing is fetched.
 * `page` is shown for the routes under it, as the app's pages are.
 */
export function renderAt(
  path: string,
  { ui, page, data = [] }: { ui?: ReactNode; page?: ReactNode; data?: [QueryKey, unknown][] },
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  for (const [key, value] of data) client.setQueryData(key, value);
  const root = createRootRoute({
    component: () => (
      <>
        {ui}
        <Outlet />
      </>
    ),
  });
  const routes = ['/', '/t/$taskId', '/t/$taskId/c/$conversationId'].map((routePath) =>
    createRoute({ getParentRoute: () => root, path: routePath, component: () => page }),
  );
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...view, client, router };
}
