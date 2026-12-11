import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { ComponentsPage } from './ComponentsPage.tsx';
import { HomePage } from './HomePage.tsx';

const rootRoute = createRootRoute({ component: Outlet });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });
const componentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ui',
  component: ComponentsPage,
});

// `#/` URLs keep today's links (`#/t/12/c/…`), which notifications open.
export const router = createRouter({
  routeTree: rootRoute.addChildren([homeRoute, componentsRoute]),
  history: createHashHistory(),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
