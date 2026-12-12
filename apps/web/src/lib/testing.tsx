// Renders a page in tests as the app does: the API, the router and toasts, against canned answers.
import { client as api } from '@duet-lite/contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { ToastProvider } from '../components/ui/index.ts';

/** An answer: JSON with a status, or a function of the request for one that depends on it. */
type Answer = { status?: number; body?: unknown } | ((request: Request) => Promise<Response>);

/** `GET /api/projects` → its answer. Anything not listed is a 404 with the API's error. */
export type Routes = Record<string, Answer>;

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const notFound = {
  status: 404,
  body: { error: { code: 'not_found', message: 'Not found.', details: null } },
};

/**
 * Points the API client at canned answers and records every call. The path is matched without its
 * query string; a route's `?…` is matched with it, before the plain one.
 */
export function fakeApi(routes: Routes) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetch = vi.fn(async (input: Request) => {
    const url = new URL(input.url);
    const text = await input.clone().text();
    calls.push({ method: input.method, path: url.pathname, body: text ? JSON.parse(text) : null });
    const answer =
      routes[`${input.method} ${url.pathname}${url.search}`] ??
      routes[`${input.method} ${url.pathname}`] ??
      notFound;
    return typeof answer === 'function' ? answer(input) : json(answer.status ?? 200, answer.body);
  });
  api.setConfig({ baseUrl: 'http://duet.test', fetch: fetch as typeof globalThis.fetch });
  return { calls, fetch };
}

/** An answer that never comes, to see a page while it loads. */
export const pending: Answer = () => new Promise<Response>(() => {});

/**
 * Renders `Page` at `path` (such as `/p/3`) under a route `pattern` (such as `/p/$projectId`).
 * Other addresses render their path, so a test can see where a link or a redirect went.
 */
export function renderPage(Page: () => ReactNode, pattern: string, path = pattern) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const root = createRootRoute({ component: Outlet });
  const page = createRoute({ getParentRoute: () => root, path: pattern, component: Page });
  const elsewhere = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: function Elsewhere() {
      return <p>At {router.state.location.pathname}</p>;
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([page, elsewhere]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

/** Waits for the page to have gone somewhere else. */
export const findElsewhere = (path: string) => screen.findByText(`At ${path}`);
