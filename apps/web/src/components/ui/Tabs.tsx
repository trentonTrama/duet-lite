import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';

type Variant = 'underline' | 'pills';
type TabsState = {
  base: string;
  value: string;
  select: (value: string) => void;
  variant: Variant;
  /** The enabled tabs' values, in order, and the panels in the page. */
  enabled: string[];
  panels: string[];
  register: (list: 'enabled' | 'panels', value: string) => () => void;
};
const TabsContext = createContext<TabsState | null>(null);

function useTabs(): TabsState {
  const tabs = use(TabsContext);
  if (!tabs) throw new Error('A Tab or TabPanel needs Tabs around it');
  return tabs;
}

// Values go in ids, so keep them to what an id allows. Every other character, `_` included, is
// spelled out as `_<hex>_`, so two values never share an id.
const ids = (base: string, value: string) => {
  const safe = value.replace(/[^a-zA-Z0-9-]/g, (c) => `_${(c.codePointAt(0) ?? 0).toString(16)}_`);
  return { tab: `${base}-tab-${safe}`, panel: `${base}-panel-${safe}` };
};

export type TabsProps = {
  /** The selected tab. Keep it in the URL where it can be shared, as a TODO's tab is. */
  value: string;
  onValueChange: (value: string) => void;
  /** `underline` for a page's views, like a TODO's Thread, Artifacts and Links; `pills` for
   * smaller views inside a panel. Each tab shows a panel: a setting that only switches, such as
   * Day, Week, Month, is a RadioGroup or ToggleTags instead. */
  variant?: Variant;
  children: ReactNode;
};

/** Holds a TabList and its TabPanels, and which one is selected. */
export function Tabs({ value, onValueChange, variant = 'underline', children }: TabsProps) {
  const base = useId();
  const [lists, setLists] = useState<{ enabled: string[]; panels: string[] }>({
    enabled: [],
    panels: [],
  });
  // Tabs and panels say they're there, so a tab knows whether it's the Tab stop and whether its
  // panel exists, even one that renders later, after its data loads.
  const register = useCallback((list: 'enabled' | 'panels', item: string) => {
    setLists((current) => ({ ...current, [list]: [...current[list], item] }));
    return () => {
      setLists((current) => {
        const at = current[list].indexOf(item);
        return { ...current, [list]: current[list].filter((_, i) => i !== at) };
      });
    };
  }, []);
  return (
    <TabsContext value={{ base, value, select: onValueChange, variant, ...lists, register }}>
      {children}
    </TabsContext>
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

export function Tab({ value, count, disabled = false, children }: TabProps) {
  const { base, value: selected, select, variant, enabled, panels, register } = useTabs();
  const on = value === selected;
  const look = tabLook[variant];
  const { tab, panel } = ids(base, value);
  useEffect(() => (disabled ? undefined : register('enabled', value)), [disabled, register, value]);
  // The selected tab is the one Tab stop. If it's disabled or not shown, such as a tab the URL
  // names but this TODO doesn't have, the first enabled tab is, so the list can still be reached.
  const stop = enabled.includes(selected) ? on : enabled[0] === value;
  return (
    <button
      type="button"
      role="tab"
      id={tab}
      aria-selected={on}
      // Only where its panel is in the page: a pointer to nothing is invalid ARIA.
      aria-controls={on && panels.includes(value) ? panel : undefined}
      tabIndex={stop ? 0 : -1}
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
        <>
          {/* Read as "Artifacts 2", not "Artifacts2": the pill's edge is the space on screen. */}
          <span className="sr-only">{` ${String(count)}`}</span>
          <span
            aria-hidden
            className="rounded-full bg-ink-050 px-1.5 font-mono text-3xs tracking-wide text-ink-700"
          >
            {count}
          </span>
        </>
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
  const { base, value: selected, register } = useTabs();
  const on = value === selected;
  useEffect(() => (on ? register('panels', value) : undefined), [on, register, value]);
  if (!on) return null;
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
