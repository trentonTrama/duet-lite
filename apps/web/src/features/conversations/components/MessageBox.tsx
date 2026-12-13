import type { Agent, MessageCreate } from '@duet-lite/contract/types';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  Button,
  Checkbox,
  Dictate,
  stopDictation,
  Textarea,
} from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { useCommand } from '../../../lib/commands.ts';
import { useMentions } from '../hooks/useMentions.ts';

export type MessageKind = NonNullable<MessageCreate['kind']>;

export interface MessageBoxProps {
  /** Saves it. False when it failed and what was typed should stay. */
  send: (body: string, kind: MessageKind) => Promise<boolean>;
  isSending: boolean;
  /** The agents `@` offers. */
  mentionable?: Agent[];
  placeholder?: string;
  /** What the box is called, for screen readers. */
  label?: string;
  sendLabel?: string;
  /** False where another box on the page is the main action, as a thread's reply is on a TODO. */
  primary?: boolean;
  /** Keeps what's typed while the box is away, such as a TODO's thread folded and opened again. */
  draftKey?: string;
  /**
   * On a TODO: true offers "Ask Claude", which unticked keeps it as a note Claude doesn't answer;
   * false, when Claude is off for the TODO, only takes notes. Left out, every message is asked.
   */
  claude?: boolean;
}

// Drafts of boxes that aren't on screen, for this window's life.
const drafts = new Map<string, string>();

const notePlaceholder = 'Add a note: saved here, Claude won’t reply…';

/**
 * The box to write in. Enter sends, Shift+Enter starts a new line, and `@` offers agents to
 * mention. What's typed stays until the message is saved, so a failed send or a live update never
 * loses it.
 */
export function MessageBox({
  send,
  isSending,
  mentionable = [],
  placeholder = 'Write a message. @ to mention an agent',
  label = 'Message',
  sendLabel = 'Send',
  primary = true,
  claude,
  draftKey,
}: MessageBoxProps) {
  const [draft, setDraft] = useState(() => (draftKey ? (drafts.get(draftKey) ?? '') : ''));
  useEffect(() => {
    if (!draftKey) return;
    if (draft) drafts.set(draftKey, draft);
    else drafts.delete(draftKey);
  }, [draftKey, draft]);
  const [ask, setAsk] = useState(true);
  const asking = claude === undefined || (claude && ask);
  const mentions = useMentions(asking ? mentionable : [], draft, setDraft);
  const listId = useId();
  const body = draft.trim();
  // C, from the app's keymap, as on today's TODO: to the page's main box, in the middle of the window.
  const box = useRef<HTMLTextAreaElement>(null);
  useCommand(
    'comment',
    () => {
      box.current?.scrollIntoView({ block: 'center' });
      box.current?.focus();
    },
    primary,
  );

  const submit = async () => {
    if (!body || isSending) return;
    // Posting stops dictation, as today.
    stopDictation();
    const sent = draft;
    if (!(await send(body, asking ? 'message' : 'note'))) return;
    // Only what was sent goes: anything typed while it was sending stays.
    setDraft((now) => (now.startsWith(sent) ? now.slice(sent.length).trimStart() : now));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Not while an input method is still composing a character.
    if (event.nativeEvent.isComposing || mentions.onKeyDown(event)) return;
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    void submit();
  };
  const optionId = (index: number) => `${listId}-${String(index)}`;

  return (
    <form
      className="relative flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {mentions.open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Agents to mention"
          className="absolute bottom-full left-0 mb-1 w-64 rounded-md border border-border bg-card py-1 shadow-md"
        >
          {mentions.options.map((agent, index) => (
            <li
              key={agent.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === mentions.active}
              // Keeps focus in the box, so the caret stays where the mention goes.
              onMouseDown={(event) => {
                event.preventDefault();
                const box = event.currentTarget.closest('form')?.querySelector('textarea');
                if (box) mentions.choose(agent, box);
              }}
              className={cn(
                'flex cursor-pointer items-baseline gap-2 px-3 py-1.5 text-sm text-body',
                index === mentions.active && 'bg-sunk text-strong',
              )}
            >
              {agent.name}
              <span className="font-mono text-2xs text-muted">@{agent.handle}</span>
            </li>
          ))}
        </ul>
      )}
      {/* Read out as the list opens and narrows, since a textarea can't be a combobox. */}
      <p aria-live="polite" className="sr-only">
        {mentions.open
          ? `${String(mentions.options.length)} ${mentions.options.length === 1 ? 'agent' : 'agents'} to mention. Up and down to choose, Enter to put one in.`
          : ''}
      </p>
      <Textarea
        ref={box}
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={mentions.open ? listId : undefined}
        aria-activedescendant={mentions.open ? optionId(mentions.active) : undefined}
        placeholder={asking ? placeholder : notePlaceholder}
        rows={2}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          mentions.track(event.target);
        }}
        onSelect={(event) => {
          mentions.track(event.currentTarget);
        }}
        onKeyDown={onKeyDown}
        className="flex-1 resize-none"
      />
      <Dictate target={box} onChange={setDraft} />
      <div className="flex flex-col items-end gap-2">
        {claude && (
          <Checkbox
            label="Ask Claude"
            checked={ask}
            onChange={(event) => {
              setAsk(event.target.checked);
            }}
          />
        )}
        <Button
          type="submit"
          variant={primary ? 'primary' : 'secondary'}
          disabled={!body || isSending}
        >
          {isSending ? 'Sending…' : asking ? sendLabel : 'Add note'}
        </Button>
      </div>
    </form>
  );
}
