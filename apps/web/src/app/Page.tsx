import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/**
 * A page's frame: its title and what's on it. Every route starts with this and nothing else; the
 * workstream that owns the page fills it in.
 */
export function Page({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-2xl">{title}</h1>
      {children}
    </div>
  );
}

/** For an address that isn't a page. */
export function NotFound() {
  return (
    <Page title="Nothing here">
      <p className="mt-2 text-sm text-body">
        This address isn’t a page in duet-lite.{' '}
        <Link to="/" className="text-link underline decoration-accent-300 underline-offset-2">
          Go to your TODOs
        </Link>
      </p>
    </Page>
  );
}
