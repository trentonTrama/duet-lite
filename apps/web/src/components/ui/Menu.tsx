import {
  createContext,
  use,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { cn } from '../../lib/cn.ts';

/** What the button that opens a menu needs: spread them onto a Button or IconButton. */
type MenuTriggerProps = {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls': string;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
};

export type MenuProps = {
  /** The button that opens it. Its own label names the menu. */
  trigger: (props: MenuTriggerProps) => ReactNode;
  /** Which edge of the button the menu lines up with. */
  align?: 'start' | 'end';
  children: ReactNode;
};

const CloseMenu = createContext<() => void>(() => undefined);

const enabledItems = (menu: HTMLElement | null) =>
  Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled])') ?? []);

/**
 * A menu button, as the ARIA pattern has it: Enter, Space or the arrows open it, the arrows, Home
 * and End move through it, a letter jumps to the next item that starts with it, and Escape or Tab
 * closes it. Choosing an item puts focus back on the button.
 */
export function Menu({ trigger, align = 'start', children }: MenuProps) {
  const [open, setOpen] = useState(false);
  // Which item to focus once the menu has rendered: the first, or the last after an ArrowUp.
  const [start, setStart] = useState<'first' | 'last'>('first');
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const id = useId();

  const openAt = (at: 'first' | 'last') => {
    setStart(at);
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const items = enabledItems(menu.current);
    (start === 'first' ? items[0] : items.at(-1))?.focus();
    // A press anywhere else closes it, without taking focus from what was pressed.
    const outside = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
    };
  }, [open, start]);

  const onTriggerKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openAt(event.key === 'ArrowUp' ? 'last' : 'first');
    }
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = enabledItems(menu.current);
    const current = items.indexOf(document.activeElement as HTMLElement);
    const focus = (index: number) => {
      event.preventDefault();
      items.at(index % items.length)?.focus();
    };
    if (event.key === 'ArrowDown') focus(current + 1);
    else if (event.key === 'ArrowUp') focus(current - 1);
    else if (event.key === 'Home') focus(0);
    else if (event.key === 'End') focus(-1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
    // Tab leaves the menu for the next control, as it would from the button.
    else if (event.key === 'Tab') close(false);
    else if (/^\S$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const letter = event.key.toLowerCase();
      const order = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      const match = order.find((item) => item.textContent.trim().toLowerCase().startsWith(letter));
      if (match) {
        event.preventDefault();
        match.focus();
      }
    }
  };

  return (
    <div ref={wrapper} className="relative inline-flex">
      {trigger({
        ref: button,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': id,
        onClick: () => {
          if (open) close(false);
          else openAt('first');
        },
        onKeyDown: onTriggerKey,
      })}
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          tabIndex={-1}
          onKeyDown={onMenuKey}
          className={cn(
            'absolute top-full z-20 mt-1 flex min-w-44 flex-col rounded-md border border-border-subtle bg-card p-1 shadow-lg outline-none',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          <CloseMenu
            value={() => {
              close(true);
            }}
          >
            {children}
          </CloseMenu>
        </div>
      )}
    </div>
  );
}

export type MenuItemProps = Omit<ComponentProps<'button'>, 'onSelect' | 'role'> & {
  /** What choosing it does. The menu closes after. */
  onSelect: () => void;
  /** `danger` for an item that deletes or can't be undone. */
  tone?: 'default' | 'danger';
};

export function MenuItem({
  onSelect,
  tone = 'default',
  disabled,
  className,
  children,
  ...props
}: MenuItemProps) {
  const close = use(CloseMenu);
  return (
    <button
      {...props}
      type="button"
      role="menuitem"
      // Only the arrows reach an item, so the menu is one stop for Tab.
      tabIndex={-1}
      // `aria-disabled`, not `disabled`: a disabled item stays in the list a screen reader reads,
      // it's only skipped by the arrows.
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (disabled) return;
        close();
        onSelect();
      }}
      className={cn(
        'flex h-8 w-full items-center gap-2 rounded-sm px-2.5 text-left text-sm outline-none [&_svg]:size-4 [&_svg]:shrink-0',
        '[transition:var(--transition-control)] focus:bg-sunk focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset',
        tone === 'danger' ? 'text-danger-600' : 'text-body focus:text-strong',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-sunk',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border-subtle" />;
}
