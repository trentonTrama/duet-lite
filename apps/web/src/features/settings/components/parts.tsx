import type { ReactNode } from 'react';
import { apiErrorMessage } from '../../../lib/apiError.ts';

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-card p-4"
    >
      <h2 id={id} className="text-lg font-medium text-strong">
        {title}
      </h2>
      {children}
    </section>
  );
}

// Only the app may change settings (the API answers 403 to anything else): say how to get to it.
export function saveError(error: unknown, fallback: string) {
  const code =
    typeof error === 'object' && error !== null && 'error' in error
      ? (error.error as { code?: unknown } | null)?.code
      : undefined;
  return code === 'forbidden'
    ? 'Only the duet-lite app can change settings. Open it from the desktop app, or from the link the server prints when it starts.'
    : apiErrorMessage(error, fallback);
}
