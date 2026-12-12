import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from 'react';

export type TooltipProps = {
  /** A short hint, such as a shortcut: "Back (⌘[)". Not for anything the control can't do without. */
  content: ReactNode;
  /** The one control it describes. */
  children: ReactElement<{ 'aria-describedby'?: string; title?: string }>;
};

// A pointer passing over a row of buttons shouldn't flash a hint on each one.
const hoverDelay = 400;
const gap = 6;
// Long enough to cross the gap to the hint, so the pointer can move onto it (WCAG 1.4.13).
const leaveDelay = 150;

/**
 * A hint above a control, on hover after a moment or at once on focus, that describes it to a
 * screen reader too. Escape hides it, and the pointer can move onto it without it going (WCAG
 * 1.4.13). It replaces the control's `title`, which would show a second, browser-drawn hint.
 */
export function Tooltip({ content, children }: TooltipProps) {
  const [shown, setShown] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const wrapper = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();

  // Fixed, from the control, so a scrolling box doesn't clip it.
  const placeTip = () => {
    const at = wrapper.current?.getBoundingClientRect();
    if (at) setPlace({ left: at.left + at.width / 2, bottom: window.innerHeight - at.top + gap });
  };
  const show = () => {
    clearTimeout(timer.current);
    placeTip();
    setShown(true);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setShown(false);
  };

  // Escape hides it. A scroll moves it with its control: hiding it instead would also hide it on
  // the scroll that tabbing to a half-hidden control sets off, a frame after it shows.
  useEffect(() => {
    if (!shown) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', placeTip, true);
    return () => {
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', placeTip, true);
    };
  }, [shown]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  const own = children.props['aria-describedby'];
  return (
    <span
      ref={wrapper}
      className="inline-flex"
      onPointerEnter={() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(show, hoverDelay);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(hide, leaveDelay);
      }}
      // From the keyboard only: a click shouldn't pop the hint up at once, skipping the delay.
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) show();
      }}
      onBlur={hide}
    >
      {cloneElement(children, {
        'aria-describedby': [own, id].filter(Boolean).join(' '),
        title: undefined,
      })}
      {/* In the page while hidden too: a description still counts when hidden, so a screen reader
          has it as focus lands, before this has rendered as shown. */}
      <span
        id={id}
        role="tooltip"
        hidden={!shown}
        style={place}
        className="fixed z-30 -translate-x-1/2 rounded-sm bg-ink-900 px-2 py-1 font-mono text-2xs tracking-wide whitespace-nowrap text-paper-0 shadow-md"
      >
        {content}
      </span>
    </span>
  );
}
