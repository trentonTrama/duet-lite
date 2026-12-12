import { client } from '@duet-lite/contract/client';
import type { Document } from '@duet-lite/contract/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { ToastProvider } from '../../components/ui/index.ts';

/** A document as the API sends it, with the spec's first example's values unless given. */
export const doc = (fields: Partial<Document> = {}): Document => ({
  id: 1,
  taskId: 12,
  meetingId: null,
  conversationId: null,
  kind: 'artifact',
  name: 'travel.md',
  mediaType: 'text/markdown',
  size: 1280,
  isText: true,
  createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-10T15:00:00Z',
  ...fields,
});

type Reply = { status?: number; body?: unknown; type?: string };
type Route = (request: Request) => Reply | Promise<Reply> | undefined;

/**
 * Answers the app's calls from `route`, by method and path: a stand-in for the API, so a test
 * sees exactly what was sent. Unknown calls get a 404.
 */
export function fakeApi(route: Route) {
  const calls: Request[] = [];
  const fetch = vi.fn(async (input: Request) => {
    calls.push(input.clone());
    const reply = (await route(input)) ?? { status: 404, body: { error: { code: 'not-found' } } };
    const status = reply.status ?? 200;
    if (status === 204) return new Response(null, { status });
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? null);
    return new Response(text, {
      status,
      headers: {
        'content-type':
          reply.type ?? (typeof reply.body === 'string' ? 'text/markdown' : 'application/json'),
      },
    });
  });
  client.setConfig({ baseUrl: 'http://duet.test', fetch: fetch as typeof globalThis.fetch });
  return { calls, fetch };
}

/** `GET /api/tasks/12/documents` → `"GET /api/tasks/12/documents"`. */
export const said = (request: Request) => `${request.method} ${new URL(request.url).pathname}`;

/**
 * Renders `ui` with a fresh query cache, as the only page of a router: the editors guard against
 * leaving with unsaved text through it. `inRouter: false` renders it as it is, for a test that
 * reads the page at once.
 */
export function renderWithApi(ui: ReactNode, { inRouter = true } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory(),
  });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{inRouter ? <RouterProvider router={router} /> : ui}</ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, queryClient, router };
}
