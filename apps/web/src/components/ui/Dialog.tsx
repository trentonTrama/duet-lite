import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { cn } from '../../lib/cn.ts';
import { IconButton } from './IconButton.tsx';
import { ToastRegion } from './Toast.tsx';

export type DialogProps = {
  open: boolean;
  /** Called with `false` when the user closes it: Escape, the close button or a click on the scrim. */
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** The buttons along the bottom, the main action last. */
  footer?: ReactNode;
  /** `lg` for wide content, such as an inbox; today's app widens its modal the same way. */
  size?: 'md' | 'lg';
  className?: string;
  children?: ReactNode;
};

/**
 * A modal over an ink scrim, from the native `<dialog>`: the browser traps focus inside it, makes
 * the page behind it inert, and puts focus back where it was when it closes. It sits near the top
 * of the window, like today's.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  size = 'md',
  className,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Escape closes it through the caller's state, so a caller that keeps it open (a form mid-save)
  // stays in charge. Left to the browser, the dialog would close while `open` still said true.
  const cancel = (event: SyntheticEvent) => {
    event.preventDefault();
    onOpenChange(false);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={cancel}
      // The browser can still close it on its own: a second Escape with no click between, which
      // Chrome doesn't let us cancel, or a `<form method="dialog">` inside. Tell the caller, or
      // `open` would stay true and the dialog could never be opened again. The event comes a moment
      // after it closes, so one that's open again by then stays open.
      onClose={() => {
        if (open && !ref.current?.open) onOpenChange(false);
      }}
      // A press on the scrim closes it. The scrim is the dialog's own backdrop, so the event's
      // target is the dialog itself; a press that starts on the content and ends outside isn't.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
      className={cn(
        'mx-auto mt-[14vh] max-h-[76vh] flex-col overflow-hidden rounded-lg border border-border-subtle bg-card p-0 text-body shadow-xl open:flex',
        'backdrop:bg-ink-900/40 [transition:opacity_var(--dur-base)_var(--ease-out)] starting:open:opacity-0',
        // One width class only: `cn` doesn't merge, so two would be settled by CSS order.
        size === 'lg' ? 'w-[min(760px,94vw)]' : 'w-[min(560px,calc(100vw-32px))]',
        className,
      )}
    >
      {open && (
        // The content is its own box inside the dialog, so a click in its padding isn't taken
        // for a click on the scrim.
        <div className="relative flex min-h-0 flex-1 flex-col">
          <header className="border-b border-border-subtle py-4 pr-12 pl-5">
            <div>
              <h2 id={titleId} className="text-lg font-medium tracking-snug text-strong">
                {title}
              </h2>
              {description && (
                <p id={descriptionId} className="mt-1 text-sm text-muted">
                  {description}
                </p>
              )}
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-auto px-5 py-4">{children}</div>
          {footer && (
            <footer className="flex justify-end gap-2 border-t border-border-subtle bg-paper-1 px-5 py-3">
              {footer}
            </footer>
          )}
          {/* Last in the DOM though shown top right, so `showModal()` focuses the first field,
              not Close: typing goes where it's meant, and Enter doesn't close it. Close is
              still focused when there's nothing else to focus. */}
          <IconButton
            label="Close"
            size="sm"
            className="absolute top-3 right-3"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            <X />
          </IconButton>
          <ToastRegion />
        </div>
      )}
    </dialog>
  );
}
