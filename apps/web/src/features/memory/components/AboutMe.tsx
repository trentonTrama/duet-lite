import type { Settings } from '@duet-lite/contract/types';
import { useRef, useState } from 'react';
import {
  Button,
  Dictate,
  Markdown,
  stopDictation,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useUpdateSettings } from '../hooks/useMemoryChanges.ts';

// Today's starting point for Write it. Headings only, for the user to fill in.
const template = `## Me
- Role, team, who I report to:
- What I'm accountable for this quarter:

## People I work with
- Name — role, how to work with them

## How I like things done
- Writing: tone, length, how I sign off
- Meetings, tools, channels I prefer

## Don'ts
- `;

/** Today's rough count: about four characters a token. */
export function approxTokens(characters: number) {
  const tokens = Math.max(0, Math.round(characters / 4));
  return tokens < 1000 ? `~${String(tokens)} tokens` : `~${(tokens / 1000).toFixed(1)}k tokens`;
}

/**
 * About me, as today: what Claude is told up front on every run, as Markdown, with Edit (Write it
 * when it's empty, from a template). ⌘↵ saves. The text is a draft over the saved copy, so a live
 * update never overwrites what's being typed.
 */
export function AboutMe({ settings }: { settings: Settings }) {
  const [editing, setEditing] = useState(false);
  const saved = settings.aboutMe;
  const text = useDraft(saved);
  const box = useRef<HTMLTextAreaElement>(null);
  const update = useUpdateSettings();
  const toast = useToast();

  const edit = () => {
    if (!saved && !text.edited) text.setDraft(template);
    setEditing(true);
  };
  const cancel = () => {
    text.discard();
    update.reset();
    setEditing(false);
  };
  const save = () => {
    // What's saved is what's in the box now: later words would only be lost.
    stopDictation();
    update.mutate(
      { body: { aboutMe: text.draft } },
      {
        onSuccess: () => {
          toast('Saved: Claude gets it from the next message');
          setEditing(false);
        },
      },
    );
  };

  return (
    <section
      aria-labelledby="about-me"
      className="rounded-lg border border-border-subtle bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="about-me" className="text-lg font-medium text-strong">
          About me
        </h2>
        <span className="text-sm text-muted">
          {saved ? `${approxTokens(saved.length)} · always sent` : 'empty'}
        </span>
        {!editing && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={edit}>
            {saved ? 'Edit' : 'Write it'}
          </Button>
        )}
      </div>
      {editing ? (
        <div className="mt-3 flex flex-col gap-2">
          {text.changedElsewhere && (
            <p role="status" className="text-sm text-body">
              This changed while you were editing. Saving keeps your version.
            </p>
          )}
          <Textarea
            ref={box}
            aria-label="About me"
            rows={16}
            mono
            autoFocus
            value={text.draft}
            placeholder="Who you are, your team, the people you work with, how you like things done…"
            onChange={(event) => {
              text.setDraft(event.target.value);
              if (update.error) update.reset();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                save();
              }
            }}
          />
          {update.error && (
            <p role="alert" className="text-sm text-danger-600">
              {apiErrorMessage(update.error, 'Couldn’t save it.')}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Dictate target={box} onChange={text.setDraft} />
            <span className="flex-1 text-xs text-muted">
              Markdown. Keep it to what’s true across all your work; put project details in a
              project brief.
            </span>
            <Button onClick={cancel}>Cancel</Button>
            <Button variant="primary" disabled={update.isPending} onClick={save}>
              Save <kbd className="font-sans text-xs opacity-80">⌘↵</kbd>
            </Button>
          </div>
        </div>
      ) : saved ? (
        <Markdown className="mt-3">{saved}</Markdown>
      ) : (
        <p className="mt-3 text-sm text-muted">
          Tell Claude who you are, who you work with and how you like things done, once, instead of
          in every TODO.{' '}
          <button
            type="button"
            onClick={edit}
            className="text-link underline decoration-accent-300 underline-offset-2"
          >
            Start from a template
          </button>
        </p>
      )}
    </section>
  );
}
