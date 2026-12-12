import type { KeyboardEvent } from 'react';
import { Button, Textarea } from '../../../components/ui/index.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useSend } from '../hooks/useThread.ts';

/**
 * The box to write in. Enter sends, Shift+Enter starts a new line. What's typed stays until the
 * message is saved, so a failed send or a live update never loses it.
 */
export function Composer({ conversationId }: { conversationId: number }) {
  const { draft, setDraft } = useDraft('');
  const { send, isSending } = useSend(conversationId);
  const body = draft.trim();

  const submit = async () => {
    if (!body || isSending) return;
    const sent = draft;
    if (!(await send(body))) return;
    // Only what was sent goes: anything typed while it was sending stays.
    setDraft((now) => (now.startsWith(sent) ? now.slice(sent.length).trimStart() : now));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Not while an input method is still composing a character.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submit();
  };

  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Textarea
        aria-label="Message"
        placeholder="Write a message. @ to mention an agent"
        rows={2}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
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
