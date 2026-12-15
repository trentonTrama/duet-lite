import type { Conversation, Document } from '@duet-lite/contract/types';
import { useRef, type KeyboardEvent } from 'react';
import { Button, Dictate, stopDictation, Textarea } from '../../../components/ui/index.ts';
import { replies, threadSummary } from '../../../lib/posts.ts';
import { ago } from '../format.ts';
import { errorMessage } from '../hooks/useArtifacts.ts';
import { documentTag, threadHref, useAddComment, type CommentTarget } from './useDocComments.ts';

const quoteClass = 'border-l-2 border-border-strong pl-3 text-sm text-muted italic';

/** The threads on one place in a document, and a box to start another when `composing`. */
export function CommentThreads({
  document,
  threads,
  target,
  composing,
  draft,
  onDraftChange,
  onCompose,
  onDone,
}: {
  document: Document;
  threads: Conversation[];
  target: CommentTarget;
  composing: boolean;
  /** What's typed in the box, kept by the document so nothing it re-renders can lose it. */
  draft: string;
  onDraftChange: (draft: string) => void;
  onCompose: () => void;
  onDone: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md bg-paper-1 p-3">
      {threads.map((thread) => (
        <Thread key={thread.id} thread={thread} document={document} />
      ))}
      {composing ? (
        <Composer
          document={document}
          target={target}
          body={draft}
          setBody={onDraftChange}
          onDone={onDone}
        />
      ) : (
        <div>
          <Button size="sm" variant="ghost" onClick={onCompose}>
            New comment on {target.section === null ? 'the document' : 'this section'}
          </Button>
        </div>
      )}
    </div>
  );
}

function Thread({ thread, document }: { thread: Conversation; document: Document }) {
  const quote = documentTag(thread, document)?.quote;
  const { title, blurb } = threadSummary(thread);
  return (
    <article className="flex flex-col gap-1.5 rounded-md border border-border-subtle bg-card px-3 py-2">
      {quote && <blockquote className={quoteClass}>{quote}</blockquote>}
      <p className="text-sm font-medium text-strong">{title}</p>
      {blurb && <p className="line-clamp-2 text-sm text-body">{blurb}</p>}
      <p className="flex items-center gap-3 font-mono text-2xs tracking-caps text-muted uppercase">
        <span>{replies(thread.replyCount)}</span>
        {ago(thread.lastMessageAt)}
        <a
          href={threadHref(thread)}
          className="text-link normal-case underline decoration-accent-300 underline-offset-2"
        >
          Open the conversation
        </a>
      </p>
    </article>
  );
}

function Composer({
  document,
  target,
  body,
  setBody,
  onDone,
}: {
  document: Document;
  target: CommentTarget;
  body: string;
  setBody: (body: string) => void;
  onDone: () => void;
}) {
  const add = useAddComment(document);
  const where =
    target.quote !== null
      ? 'this passage'
      : target.section !== null
        ? `“${target.section}”`
        : 'the whole document';

  const box = useRef<HTMLTextAreaElement>(null);
  const send = () => {
    if (!body.trim() || add.isPending) return;
    stopDictation();
    add.mutate(
      { target, body },
      {
        onSuccess: () => {
          setBody('');
          onDone();
        },
      },
    );
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // ⌘↵ sends, as in today's comment boxes.
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      send();
    }
    if (event.key === 'Escape' && !body) onDone();
  };

  return (
    <div className="flex flex-col gap-2">
      {target.quote !== null && <blockquote className={quoteClass}>{target.quote}</blockquote>}
      <Textarea
        ref={box}
        aria-label={`Comment on ${where}`}
        placeholder={`Comment on ${where}: ask a question or say what to change…`}
        value={body}
        autoFocus
        rows={3}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      {add.isError && (
        <p role="alert" className="text-sm text-danger-600">
          {errorMessage(add.error, 'Couldn’t add the comment.')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Dictate target={box} onChange={setBody} />
        <Button
          size="sm"
          onClick={() => {
            stopDictation();
            setBody('');
            onDone();
          }}
        >
          Cancel
        </Button>
        <Button size="sm" variant="primary" onClick={send} disabled={!body.trim() || add.isPending}>
          {add.isPending ? 'Sending…' : 'Comment'}
        </Button>
      </div>
    </div>
  );
}
