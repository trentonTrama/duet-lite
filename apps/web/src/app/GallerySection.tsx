import type { ReactNode } from 'react';

/** One group of examples on the `#/ui` page. */
export function GallerySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-mono text-2xs font-normal tracking-caps text-muted uppercase">{title}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}
