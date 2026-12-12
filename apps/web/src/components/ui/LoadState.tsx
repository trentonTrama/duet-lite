import { apiErrorMessage } from '../../lib/apiError.ts';
import { cn } from '../../lib/cn.ts';
import { Button } from './Button.tsx';

/** While something loads: a quiet line, read out politely. */
export function Loading({ children, className }: { children: string; className?: string }) {
  return (
    <p role="status" className={cn('py-4 text-sm text-muted', className)}>
      {children}
    </p>
  );
}

/** When something couldn't load: what went wrong, from the API if it said, and Try again. */
export function LoadError({
  error,
  what,
  onRetry,
  className,
}: {
  error: unknown;
  /** Says what didn't load: `Couldn’t load the projects.` when the API gives no reason. */
  what: string;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={cn('flex flex-col items-start gap-2 py-4 text-sm', className)}>
      <p className="text-body">{apiErrorMessage(error, what)}</p>
      <Button size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
