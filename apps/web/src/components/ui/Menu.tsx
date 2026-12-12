import {
  createContext,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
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

// Between the button and the menu, in px.
const gap = 4;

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
  const [place, setPlace] = useState<CSSProperties>({});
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

  // Placed `fixed` from the button, so a scrolling list or a dialog's body doesn't clip it. Below
  // the button, or above it when there's no room below. It follows the button when the page
  // scrolls or resizes: closing instead would also close it on the scroll that focusing a
  // half-hidden button sets off, which arrives a frame after the menu opens.
  useLayoutEffect(() => {
    if (!open) return;
    const placeMenu = () => {
      if (!button.current || !menu.current) return;
      const at = button.current.getBoundingClientRect();
      const height = menu.current.offsetHeight;
      const below = at.bottom + gap + height <= window.innerHeight || at.top < height + gap;
      setPlace({
        ...(below ? { top: at.bottom + gap } : { bottom: window.innerHeight - at.top + gap }),
        ...(align === 'end'
          ? { right: document.documentElement.clientWidth - at.right }
          : { left: at.left }),
      });
    };
    placeMenu();
    window.addEventListener('scroll', placeMenu, true);
    window.addEventListener('resize', placeMenu);
    return () => {
      window.removeEventListener('scroll', placeMenu, true);
      window.removeEventListener('resize', placeMenu);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const items = enabledItems(menu.current);
    // With nothing to choose, the menu itself takes focus, so Escape still reaches it.
    const first = start === 'first' ? items[0] : items.at(-1);
    // Without scrolling: focus can land before the menu is placed.
    (first ?? menu.current)?.focus({ preventScroll: true });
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
      items.at(index % items.length)?.focus({ preventScroll: true });
    };
    // From no item (the menu itself, or a disabled item that was clicked), the arrows start at
    // the ends.
    if (event.key === 'ArrowDown') focus(current + 1);
    else if (event.key === 'ArrowUp') focus(current === -1 ? -1 : current - 1);
    else if (event.key === 'Home') focus(0);
    else if (event.key === 'End') focus(-1);
    else if (event.key === 'Escape') {
      // Handled here: a page-wide Escape shortcut shouldn't act on the same press.
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
    // Tab leaves the menu for the control after the button, or before it with Shift, as it would
    // from the button: focus goes back to the button first, so the browser moves on from there
    // rather than from an item that's about to go.
    else if (event.key === 'Tab') close(true);
    else if (/^\S$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const letter = event.key.toLowerCase();
      const order = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      const match = order.find((item) => item.textContent.trim().toLowerCase().startsWith(letter));
      if (match) {
        event.preventDefault();
        match.focus({ preventScroll: true });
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
          style={place}
          className="fixed z-20 flex min-w-44 flex-col rounded-md border border-border-subtle bg-card p-1 shadow-lg outline-none"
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

// No `onClick`: the item's own runs `onSelect` and closes the menu, and would replace it.
export type MenuItemProps = Omit<ComponentProps<'button'>, 'onSelect' | 'onClick' | 'role'> & {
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
