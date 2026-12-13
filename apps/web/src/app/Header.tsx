import { Link, useRouter } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react';
import { useEffect } from 'react';
import { IconButton, Menu, MenuItem, Tooltip } from '../components/ui/index.ts';
import { NotifyButton } from '../features/notifications/index.ts';
import { JumpToTask, NewTaskButton } from '../features/tasks/index.ts';
import { useHistoryNav } from './useHistoryNav.ts';

// Pages reached less often than the sidebar's, in the header's menu. Today's app has none of them.
const more = [
  { to: '/prompts', label: 'Prompts' },
  { to: '/agents', label: 'Agents' },
  { to: '/settings', label: 'Settings' },
] as const;

/**
 * Across the top, as today: Back and Forward, the name, and on the right what's always at hand.
 * In a browser, that includes today's notifications button; the desktop app has its own in its menu.
 */
export function Header() {
  const { history, navigate } = useRouter();
  const can = useHistoryNav();

  // ⌘[ and ⌘], as today. The browser has its own, but the desktop app doesn't.
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.key === '[') history.back();
      else if (event.key === ']') history.forward();
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', keys);
    return () => {
      document.removeEventListener('keydown', keys);
    };
  }, [history]);

  return (
    <header className="col-span-full flex items-center gap-2.5 border-b border-border bg-paper-0 px-3.5">
      <nav aria-label="History" className="flex gap-0.5">
        <Tooltip content="Back (⌘[)">
          <IconButton
            label="Back"
            size="sm"
            disabled={!can.back}
            onClick={() => {
              history.back();
            }}
          >
            <ChevronLeft />
          </IconButton>
        </Tooltip>
        <Tooltip content="Forward (⌘])">
          <IconButton
            label="Forward"
            size="sm"
            disabled={!can.forward}
            onClick={() => {
              history.forward();
            }}
          >
            <ChevronRight />
          </IconButton>
        </Tooltip>
      </nav>
      <Link
        to="/"
        aria-label="duet-lite"
        className="rounded-xs font-medium tracking-snug text-strong outline-none focus-visible:ring-3 focus-visible:ring-focus"
      >
        Duet
        <span aria-hidden className="text-muted">
          ·
        </span>
        lite
      </Link>
      <div className="flex-1" />
      <NotifyButton />
      <JumpToTask />
      <NewTaskButton />
      <Menu
        align="end"
        trigger={(props) => (
          <IconButton label="More pages" size="sm" {...props}>
            <Ellipsis />
          </IconButton>
        )}
      >
        {more.map(({ to, label }) => (
          <MenuItem
            key={to}
            onSelect={() => {
              void navigate({ to });
            }}
          >
            {label}
          </MenuItem>
        ))}
      </Menu>
    </header>
  );
}
