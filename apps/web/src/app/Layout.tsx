import { getHealthOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';
import { Button } from '../components/ui/index.ts';
import { useRunNotifications } from '../features/notifications/index.ts';
import { PromptPalette } from '../features/prompts/index.ts';
import { QuestionInboxShortcut } from '../features/tasks/index.ts';
import { useLiveUpdates } from '../lib/live/useLiveUpdates.ts';
import { useShortcuts } from '../lib/useShortcuts.ts';
import { useUnread } from './useUnread.ts';
import { Header } from './Header.tsx';
import { Sidebar } from './Sidebar.tsx';

/** Today's frame: the header across the top, the sidebar down the left, the page beside it. */
export function Layout() {
  useLiveUpdates();
  useShortcuts();
  useUnread();
  useRunNotifications();
  return (
    <div className="grid h-dvh grid-cols-[320px_1fr] grid-rows-[48px_auto_1fr] max-md:grid-cols-1 max-md:grid-rows-[48px_auto_auto_1fr]">
      <a
        href="#main"
        onClick={(event) => {
          // A plain `#main` would be taken for a route; move focus instead.
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only rounded-md bg-card px-3 py-2 text-sm text-strong shadow-md focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-40"
      >
        Skip to the page
      </a>
      <Header />
      <Connection />
      <Sidebar />
      <main
        id="main"
        tabIndex={-1}
        className="min-h-0 overflow-y-auto bg-paper-0 outline-none max-md:row-start-4"
      >
        <Outlet />
      </main>
      {/* Today's A and Q, from any page. */}
      <PromptPalette />
      <QuestionInboxShortcut />
    </div>
  );
}

/**
 * Says so when the API can't be reached, over every page, rather than leaving each one empty.
 * Nothing shows while it's fine, or while the first check is on its way.
 */
function Connection() {
  const health = useQuery({
    ...getHealthOptions(),
    retry: 1,
    // Often while it's lost, now and then while it's fine, so a server that stops is noticed.
    refetchInterval: (query) => (query.state.status === 'error' ? 10_000 : 30_000),
  });
  return (
    <div role="alert" className="col-span-full">
      {health.isError && (
        <p className="flex items-center gap-3 border-b border-danger-100 bg-danger-100 px-4 py-1.5 text-sm text-danger-600">
          Can’t reach duet-lite. Is it still running?
          {/* A button, not a link: vermilion on the danger wash is under 4.5:1. */}
          <Button
            size="sm"
            onClick={() => {
              void health.refetch();
            }}
          >
            Try again
          </Button>
        </p>
      )}
    </div>
  );
}
