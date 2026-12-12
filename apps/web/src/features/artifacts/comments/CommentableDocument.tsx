import type { Conversation, Document } from '@duet-lite/contract/types';
import { MessageSquare } from 'lucide-react';
import { useBlocker } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { Button, Markdown } from '../../../components/ui/index.ts';
import { ArtifactBody } from '../components/ArtifactBody.tsx';
import { artifactType } from '../format.ts';
import { CommentThreads } from './CommentThreads.tsx';
import { passage, splitSections } from './sections.ts';
import { documentTag, useDocComments, type CommentTarget } from './useDocComments.ts';

// Which place's threads are open: a section's heading, or the whole document.
const WHOLE = Symbol('whole');
type Place = string | typeof WHOLE;
const placeOf = (section: string | null): Place => section ?? WHOLE;
// A draft belongs to the place and passage it's about.
const draftKey = ({ section, quote }: CommentTarget) => JSON.stringify([section, quote]);

/**
 * A text artifact that can be commented on, as today: select a passage and choose "Comment on
 * this", use a section's button in the margin, or comment on the whole document. Each comment
 * starts a conversation tagged with the document, the section and the passage.
 */
export function CommentableDocument({
  document,
  content,
}: {
  document: Document;
  content: string;
}) {
  const threads = useDocComments(document);
  const sections = artifactType(document) === 'markdown' ? splitSections(content) : null;
  const [open, setOpen] = useState<Place | null>(null);
  const [composing, setComposing] = useState<CommentTarget | null>(null);
  const [selection, setSelection] = useState<{
    target: CommentTarget;
    top: number;
    left: number;
  } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // Kept here, above the sections, so neither opening another place nor a live update that
  // moves the sections around can lose a comment being written.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const writing = Object.values(drafts).some((draft) => draft.trim() !== '');
  useBlocker({
    shouldBlockFn: () => !window.confirm('Discard the comment you’re writing?'),
    disabled: !writing,
    enableBeforeUnload: writing,
  });

  const headings = new Set(sections?.map((section) => section.heading));
  const placeOfThread = (thread: Conversation): Place => {
    const section = documentTag(thread, document)?.section ?? null;
    return section !== null && headings.has(section) ? section : WHOLE;
  };
  const all = threads.data ?? [];
  const threadsAt = (place: Place) => all.filter((thread) => placeOfThread(thread) === place);

  // Shows "Comment on this" under a passage selected inside one section, by mouse or keyboard.
  const noticeSelection = () => {
    const selected = window.getSelection();
    const text = selected ? passage(selected.toString()) : '';
    // A selection starts in a text node, or in an element after a triple-click.
    const anchor = selected?.anchorNode;
    const start = anchor instanceof Element ? anchor : anchor?.parentElement;
    const from = start?.closest<HTMLElement>('[data-section]');
    if (!selected || !text || !from || !root.current?.contains(from)) {
      setSelection(null);
      return;
    }
    const rect = selected.getRangeAt(0).getBoundingClientRect();
    const box = root.current.getBoundingClientRect();
    const section = from.dataset['section'] ?? '';
    setSelection({
      target: { section: section === '' ? null : section, quote: text },
      top: rect.bottom - box.top + 6,
      left: Math.max(0, rect.left - box.left),
    });
  };

  const compose = (target: CommentTarget) => {
    setOpen(placeOf(target.section));
    setComposing(target);
    setSelection(null);
  };
  const toggle = (section: string | null) => {
    const place = placeOf(section);
    if (open === place && composing === null) {
      setOpen(null);
      return;
    }
    setOpen(place);
    // With nothing to show yet, go straight to writing one, as today.
    setComposing(threadsAt(place).length ? null : { section, quote: null });
  };

  const threadsFor = (section: string | null) => {
    const place = placeOf(section);
    if (open !== place) return null;
    const here = composing !== null && placeOf(composing.section) === place;
    const target = here ? composing : { section, quote: null };
    return (
      <CommentThreads
        document={document}
        threads={threadsAt(place)}
        target={target}
        composing={here}
        draft={drafts[draftKey(target)] ?? ''}
        onDraftChange={(draft) => {
          setDrafts((all) => ({ ...all, [draftKey(target)]: draft }));
        }}
        onCompose={() => {
          setComposing({ section, quote: null });
        }}
        onDone={() => {
          setComposing(null);
        }}
      />
    );
  };

  const whole = threadsAt(WHOLE).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle pb-2">
        <p className="flex-1 text-sm text-muted">
          {all.length
            ? `${String(all.length)} comment thread${all.length === 1 ? '' : 's'} on this document`
            : sections
              ? 'Select text, or use the comment button beside a section, to comment.'
              : 'Select text to comment on it.'}
        </p>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={open === WHOLE}
          onClick={() => {
            toggle(null);
          }}
        >
          <MessageSquare aria-hidden />
          Comment on the whole document{whole ? ` · ${String(whole)}` : ''}
        </Button>
      </div>
      {threads.isError && <p className="text-sm text-danger-600">Couldn’t load the comments.</p>}
      {threadsFor(null)}
      <div
        ref={root}
        className="relative flex flex-col gap-1"
        onMouseUp={noticeSelection}
        onKeyUp={noticeSelection}
      >
        {sections ? (
          sections.map((section, i) => {
            // By heading, so a section added above doesn't move this one's box to another element.
            const key = `${section.heading ?? ''}#${String(sections.slice(0, i).filter((other) => other.heading === section.heading).length)}`;
            const count = section.heading === null ? 0 : threadsAt(section.heading).length;
            return (
              <div key={key} className="group relative pr-12">
                <div data-section={section.heading ?? ''}>
                  <Markdown>{section.source}</Markdown>
                </div>
                {section.heading !== null && (
                  <Button
                    size="sm"
                    variant="ghost"
                    // The count it shows is in its name, so what's seen is what's said.
                    aria-label={
                      count
                        ? `Show ${String(count)} comment${count === 1 ? '' : 's'} on “${section.heading}”`
                        : `Comment on “${section.heading}”`
                    }
                    aria-expanded={open === section.heading}
                    className="absolute top-0 right-0"
                    onClick={() => {
                      toggle(section.heading);
                    }}
                  >
                    <MessageSquare aria-hidden />
                    {count ? <span className="font-mono text-2xs">{count}</span> : null}
                  </Button>
                )}
                {section.heading !== null && threadsFor(section.heading)}
              </div>
            );
          })
        ) : (
          <div data-section="">
            <ArtifactBody document={document} content={content} />
          </div>
        )}
        {selection && (
          <Button
            size="sm"
            variant="secondary"
            className="absolute z-10 shadow-md"
            style={{ top: selection.top, left: selection.left }}
            // Keeps the selection while the button is pressed.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              compose(selection.target);
            }}
          >
            <MessageSquare aria-hidden />
            Comment on this
          </Button>
        )}
      </div>
    </div>
  );
}
