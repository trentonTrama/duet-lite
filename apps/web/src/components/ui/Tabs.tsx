import {
  createContext,
  use,
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';

type Variant = 'underline' | 'pills';
type TabsState = { base: string; value: string; select: (value: string) => void; variant: Variant };
const TabsContext = createContext<TabsState | null>(null);

function useTabs(): TabsState {
  const tabs = use(TabsContext);
  if (!tabs) throw new Error('A Tab or TabPanel needs Tabs around it');
  return tabs;
}

// Values go in ids, so keep them to what an id allows.
const ids = (base: string, value: string) => {
  const safe = value.replace(/[^\w-]/g, '_');
  return { tab: `${base}-tab-${safe}`, panel: `${base}-panel-${safe}` };
};

export type TabsProps = {
  /** The selected tab. Keep it in the URL where it can be shared, as a TODO's tab is. */
  value: string;
  onValueChange: (value: string) => void;
  /** `underline` for a page's views, like a TODO's Thread, Artifacts and Links; `pills` for a
   * small switch inside a panel. */
  variant?: Variant;
  children: ReactNode;
};

/** Holds a TabList and its TabPanels, and which one is selected. */
export function Tabs({ value, onValueChange, variant = 'underline', children }: TabsProps) {
  const base = useId();
  return (
    <TabsContext value={{ base, value, select: onValueChange, variant }}>{children}</TabsContext>
  );
}

/**
 * The row of tabs. Left and Right move between them and select as they go, Home and End jump to
 * the ends, and only the selected tab is a stop for Tab, as the ARIA tabs pattern has it.
 */
export function TabList({ label, children }: { label: string; children: ReactNode }) {
  const { variant } = useTabs();
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
    );
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const to = {
      ArrowRight: current + 1,
      ArrowLeft: current - 1,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (to === undefined || current === -1) return;
    event.preventDefault();
    const tab = tabs.at(to % tabs.length);
    tab?.focus();
    tab?.click();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={move}
      className={cn(
        'flex',
        variant === 'underline'
          ? 'gap-1 border-b border-border'
          : 'w-fit gap-1 rounded-md bg-sunk p-1 inset-shadow-press',
      )}
    >
      {children}
    </div>
  );
}

const tabLook: Record<Variant, { base: string; on: string; off: string }> = {
  // The selected tab is marked in ink, not vermilion: that's for the view's one main action.
  underline: {
    base: '-mb-px h-9 border-b-2 px-3',
    on: 'border-ink-900 text-strong',
    off: 'border-transparent text-muted hover:text-strong',
  },
  // On paper-2, so the unselected tabs are `text-body`: `text-muted` is under 4.5:1 there.
  pills: {
    base: 'h-7 rounded-sm px-3',
    on: 'bg-card text-strong shadow-sm',
    off: 'text-body hover:text-strong',
  },
};

export type TabProps = {
  value: string;
  /** A count beside the label, as today's tabs show: "Artifacts 3". */
  count?: number;
  disabled?: boolean;
  children: ReactNode;
};

export function Tab({ value, count, disabled, children }: TabProps) {
  const { base, value: selected, select, variant } = useTabs();
  const on = value === selected;
  const look = tabLook[variant];
  const { tab, panel } = ids(base, value);
  const button = useRef<HTMLButtonElement>(null);
  // Points at its panel only when there is one: only the selected panel is rendered, and tabs
  // used as a switch, such as Day, Week, Month, have none. A pointer to nothing is invalid ARIA.
  useEffect(() => {
    if (on && document.getElementById(panel)) button.current?.setAttribute('aria-controls', panel);
    else button.current?.removeAttribute('aria-controls');
  }, [on, panel]);
  return (
    <button
      ref={button}
      type="button"
      role="tab"
      id={tab}
      aria-selected={on}
      tabIndex={on ? 0 : -1}
      disabled={disabled}
      onClick={() => {
        select(value);
      }}
      className={cn(
        'inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap outline-none',
        '[transition:var(--transition-control)] focus-visible:ring-3 focus-visible:ring-focus',
        'disabled:pointer-events-none disabled:opacity-50',
        look.base,
        on ? look.on : look.off,
      )}
    >
      {children}
      {count !== undefined && (
        <span className="rounded-full bg-ink-050 px-1.5 font-mono text-3xs tracking-wide text-ink-700">
          {count}
        </span>
      )}
    </button>
  );
}

/** What a tab shows. Only the selected one is rendered. */
export function TabPanel({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  const { base, value: selected } = useTabs();
  if (value !== selected) return null;
  const { tab, panel } = ids(base, value);
  return (
    <div
      role="tabpanel"
      id={panel}
      aria-labelledby={tab}
      tabIndex={0}
      className={cn('outline-none focus-visible:ring-3 focus-visible:ring-focus', className)}
    >
      {children}
    </div>
  );
}
