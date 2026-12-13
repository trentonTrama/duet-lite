import type { Agent } from '@duet-lite/contract/types';
import { useId, useRef, type KeyboardEvent } from 'react';
import { Button, Textarea } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { useCommand } from '../../../lib/commands.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useMentions } from '../hooks/useMentions.ts';
import { useAgentsById, useConversation, useSend } from '../hooks/useThread.ts';

/**
 * The box to write in. Enter sends, Shift+Enter starts a new line, and `@` offers the
 * conversation's agents to mention. What's typed stays until the message is saved, so a failed
 * send or a live update never loses it.
 */
export function Composer({ conversationId }: { conversationId: number }) {
  const { draft, setDraft } = useDraft('');
  const { send, isSending } = useSend(conversationId);
  const mentions = useMentions(useMentionable(conversationId), draft, setDraft);
  const listId = useId();
  const body = draft.trim();
  // C, from the app's keymap, as on today's TODO: to the box, in the middle of the window.
  const box = useRef<HTMLTextAreaElement>(null);
  useCommand('comment', () => {
    box.current?.scrollIntoView({ block: 'center' });
    box.current?.focus();
  });

  const submit = async () => {
    if (!body || isSending) return;
    const sent = draft;
    if (!(await send(body))) return;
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
        aria-label="Message"
        aria-autocomplete="list"
        aria-controls={mentions.open ? listId : undefined}
        aria-activedescendant={mentions.open ? optionId(mentions.active) : undefined}
        placeholder="Write a message. @ to mention an agent"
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
      <Button type="submit" variant="primary" disabled={!body || isSending}>
        {isSending ? 'Sending…' : 'Send'}
      </Button>
    </form>
  );
}

/** The agents in the conversation that answer, in its order. */
function useMentionable(conversationId: number): Agent[] {
  const agentIds = useConversation(conversationId).data?.agentIds ?? [];
  const agents = useAgentsById();
  return agentIds
    .map((agentId) => agents.get(agentId))
    .filter((agent): agent is Agent => agent?.isEnabled === true);
}
