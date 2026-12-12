import { client } from '@duet-lite/contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { ToastProvider } from '../../components/ui/index.ts';

type Answer = { status?: number; body?: unknown };
/** What the fake API says, by `METHOD /path?query`. A function sees the request's body. */
export type Api = Record<string, Answer | ((body: unknown) => Answer)>;

/**
 * Points the generated client at a fake API for one test, and records what it was asked. A call
 * the test didn't expect answers 404, as the real one would for something that isn't there.
 */
export function fakeApi(api: Api) {
  const calls: { key: string; body: unknown }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    // The generated client always passes a Request.
    const request = input as Request;
    const url = new URL(request.url);
    const key = `${request.method} ${url.pathname}${url.search}`;
    const text = await request.text();
    const body: unknown = text ? JSON.parse(text) : undefined;
    calls.push({ key, body });
    const entry = api[key];
    const answer = typeof entry === 'function' ? entry(body) : (entry ?? { status: 404 });
    const status = answer.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(answer.body ?? {}), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  client.setConfig({ baseUrl: 'http://duet.test', fetch, auth: 'test' });
  return calls;
}

/**
 * Renders a piece of the app at an address, with what it needs around it. `route` is the
 * pattern it's mounted at, for a page that reads its params.
 */
export function renderAt(ui: ReactNode, path = '/', route = '$') {
  // The router restores the scroll position, which jsdom doesn't do.
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute();
  const anyPage = createRoute({ getParentRoute: () => root, path: route, component: () => ui });
  const router = createRouter({
    routeTree: root.addChildren([anyPage]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return {
    router,
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>,
    ),
  };
}
