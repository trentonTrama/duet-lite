import { createContext, use, useCallback, useRef, useState, type ReactNode } from 'react';

type Toast = { id: number; message: string };
type Show = (message: string) => void;

// Two contexts, so what calls `useToast()` doesn't render again each time a note comes or goes.
const ShowContext = createContext<Show | null>(null);
const ListContext = createContext<Toast[] | null>(null);

// Long enough to read a sentence, and for a screen reader to say it; today's 1.6s isn't.
const shownFor = 4000;
// Older ones give way, so a burst of errors doesn't cover the page.
const most = 3;

/**
 * Short notes at the bottom of the window, such as "Marked unread" or an error, like today's.
 * Wrap the app in it once, and call `useToast()` to show one.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback<Show>((message) => {
    const id = next.current++;
    setToasts((current) => [...current, { id, message }].slice(-most));
    setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, shownFor);
  }, []);
  return (
    <ShowContext value={show}>
      <ListContext value={toasts}>
        {children}
        <ToastRegion />
      </ListContext>
    </ShowContext>
  );
}

/**
 * Where the notes show and are read out. The provider has one in the page, and an open Dialog
 * has its own: a modal dialog covers the page's with its scrim and makes it inert, so a note
 * shown while it's open, such as a failed save, would be neither seen nor heard.
 */
export function ToastRegion() {
  const toasts = use(ListContext);
  if (!toasts) return null;
  return (
    // Always in the page, even empty: a live region only reads out what's added to it once it's
    // there. Polite, so a note doesn't cut off what's being read. No `status` role: a page's own
    // status line keeps that name to itself.
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex flex-col items-center gap-2"
    >
      {toasts.map((toast) => (
        <p
          key={toast.id}
          className="max-w-[min(480px,calc(100vw-32px))] rounded-md bg-ink-900 px-3 py-1.5 text-sm text-paper-0 shadow-lg"
        >
          {toast.message}
        </p>
      ))}
    </div>
  );
}

/** Shows a short note. Needs a `ToastProvider` above it. */
export function useToast(): Show {
  const show = use(ShowContext);
  if (!show) throw new Error('useToast needs a ToastProvider above it');
  return show;
}
