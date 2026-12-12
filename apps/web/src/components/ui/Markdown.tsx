import { Check } from 'lucide-react';
import { useMemo, type ComponentProps, type ElementType } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../../lib/cn.ts';
import { todoReferences } from './todoReferences.ts';

// Where a link may go: the web, an email address, or a page of the app itself (`#/t/12`). Anything
// else, such as `javascript:`, loses its target and stays as text. So do in-page anchors such as a
// footnote's `#user-content-fn-1`: with `#/` routes, following one would leave the page.
const safeUrl = (url: string) => (/^(https?:|mailto:|#\/)/i.test(url) ? url : '');

const heading = 'mt-4 mb-2 font-medium tracking-snug text-strong first:mt-0';
const headingSize = ['text-xl', 'text-lg', 'text-md', 'text-sm', 'text-sm', 'text-sm'];

// react-markdown hands each component the tree node it came from; it isn't an HTML attribute.
function plain<P extends { node?: unknown }>(props: P): Omit<P, 'node'> {
  const copy = { ...props };
  delete copy.node;
  return copy;
}

// Text from Claude, files and the API is drawn by React from the Markdown's tree, never as HTML.
// Raw HTML in it shows as the text it is, as today's app does: no `rehype-raw`, ever.
function components(headingStart: number): Components {
  // A Markdown `#` is a heading below the page's own, so the outline stays in order.
  const level = (depth: number) => {
    const Tag = `h${String(Math.min(6, headingStart + depth - 1))}` as ElementType;
    // react-markdown's own `className` adds to ours, never replaces it: so for every element.
    const Heading = ({ className, ...props }: ComponentProps<'h1'> & { node?: unknown }) => (
      <Tag {...plain(props)} className={cn(heading, headingSize[depth - 1], className)} />
    );
    return Heading;
  };
  return {
    h1: level(1),
    h2: level(2),
    h3: level(3),
    h4: level(4),
    h5: level(5),
    h6: level(6),
    p: ({ className, ...props }) => (
      <p {...plain(props)} className={cn('my-2 first:mt-0 last:mb-0', className)} />
    ),
    ul: ({ className, ...props }) => (
      <ul
        className={cn(
          'my-2 pl-5',
          // A task list shows its boxes, not bullets.
          className?.includes('contains-task-list') ? 'list-none pl-0' : 'list-disc',
          className,
        )}
        {...plain(props)}
      />
    ),
    ol: ({ className, ...props }) => (
      <ol {...plain(props)} className={cn('my-2 list-decimal pl-5', className)} />
    ),
    li: ({ className, ...props }) => <li {...plain(props)} className={cn('my-0.5', className)} />,
    // A task's box is a mark, not a control: it's ticked in the text, not from here. A disabled
    // checkbox would be a control with no label.
    input: ({ checked }) => (
      <span
        role="img"
        aria-label={checked ? 'Done' : 'To do'}
        className={cn(
          'mr-1.5 inline-grid size-3.5 place-items-center rounded-xs border-[1.5px] align-[-2px]',
          checked ? 'border-accent bg-accent text-on-accent' : 'border-ink-500 bg-paper-0',
        )}
      >
        {checked && <Check aria-hidden strokeWidth={3.5} className="size-2.5" />}
      </span>
    ),
    blockquote: ({ className, ...props }) => (
      <blockquote
        {...plain(props)}
        className={cn('my-2 border-l-2 border-border-strong pl-3 text-muted', className)}
      />
    ),
    hr: () => <hr className="my-4 border-border" />,
    a: ({ href = '', className, ...props }) => {
      // The web opens apart from the app. Its own pages open in place, and an email address in
      // the mail app, with no empty tab beside it.
      const away = /^https?:/i.test(href);
      return (
        <a
          {...plain(props)}
          href={href || undefined}
          className={cn(
            'text-link underline decoration-accent-300 underline-offset-2 hover:decoration-current',
            className,
          )}
          {...(away && { target: '_blank', rel: 'noopener noreferrer' })}
        />
      );
    },
    // No images: one from the web would tell its server that this was read, and when. Its alt
    // text stands in.
    img: ({ alt }) => <span className="text-muted">{alt}</span>,
    pre: ({ className, ...props }) => (
      <pre
        {...plain(props)}
        className={cn(
          'my-2 overflow-x-auto rounded-md bg-sunk p-3 font-mono text-xs leading-relaxed text-strong inset-shadow-press [&_code]:bg-transparent [&_code]:p-0',
          className,
        )}
      />
    ),
    code: ({ className, ...props }) => (
      <code
        {...plain(props)}
        className={cn('rounded-xs bg-sunk px-1 font-mono text-xs text-strong', className)}
      />
    ),
    table: ({ className, ...props }) => (
      // Wide tables scroll on their own rather than widening the page.
      <div className="my-2 overflow-x-auto">
        <table {...plain(props)} className={cn('border-collapse text-sm', className)} />
      </div>
    ),
    th: ({ className, ...props }) => (
      <th
        {...plain(props)}
        className={cn(
          'border border-border bg-paper-1 px-2 py-1 text-left font-medium text-strong',
          className,
        )}
      />
    ),
    td: ({ className, ...props }) => (
      <td {...plain(props)} className={cn('border border-border px-2 py-1', className)} />
    ),
  };
}

export type MarkdownProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** Markdown from Claude, a file or the API. */
  children: string;
  /** The level a Markdown `#` becomes: one below the heading it sits under. */
  headingStart?: 2 | 3 | 4 | 5 | 6;
};

/**
 * The one way to show Markdown: GitHub's flavour (tables, task lists, strikethrough, bare links),
 * `#12` linked to that TODO, as today's app does, and no raw HTML.
 */
export function Markdown({ children, className, headingStart = 3, ...props }: MarkdownProps) {
  // Made once per level: new components on each render would remount the whole text.
  const drawn = useMemo(() => components(headingStart), [headingStart]);
  return (
    <div className={cn('text-sm leading-relaxed text-body', className)} {...props}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, todoReferences]}
        components={drawn}
        urlTransform={safeUrl}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
