import {
  createMeetingConversationMutation,
  listMeetingConversationsOptions,
} from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { MessageSquare } from 'lucide-react';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { Button, Dictate, Input, stopDictation, useToast } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { fromNow } from '../dates.ts';
import { refresh } from '../queries.ts';
import { useNow } from '../useNow.ts';
import { problem } from '../useSync.ts';
import { phase } from './when.ts';

// Today's questions after a meeting: the label, and what Claude is asked.
const SUGGESTIONS = [
  ['What did we decide?', 'What did we decide in this meeting, and who agreed?'],
  ['What did I commit to?', 'What did I say I would do, and by when?'],
  ['Disagreements', 'Where did people disagree, and was it resolved?'],
  ['What was left open?', 'What questions were left open or parked for later?'],
] as const;

/**
 * Today's **Ask about this meeting**: the question starts a conversation that belongs to the
 * meeting, and the page opens it, where Claude answers.
 */
export function MeetingAsk({ meeting }: { meeting: Meeting }) {
  const now = useNow();
  const after = phase(meeting, now) !== 'before';
  const [question, setQuestion] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const [tried, setTried] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const id = useId();
  const ask = useMutation({
    ...createMeetingConversationMutation(),
    onSuccess: async (conversation) => {
      setQuestion('');
      await navigate({
        to: '/conversations/$conversationId',
        params: { conversationId: String(conversation.id) },
      });
      await refresh(client, /conversations?$/i);
    },
    onError: (error) => {
      toast(problem(error));
    },
  });
  const send = (text: string) => {
    if (!text.trim() || ask.isPending) return;
    ask.mutate({ path: { meetingId: meeting.id }, body: { body: text.trim() } });
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    stopDictation();
    send(question);
  };
  const empty = tried && !question.trim();
  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-2">
      <h2 id={`${id}-heading`} className="text-md">
        Ask about this meeting
      </h2>
      {/* Today's page asks nothing about a meeting that's no longer on the calendar. */}
      {!meeting.isCancelled && (
        <>
          <form noValidate onSubmit={submit} className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Input
                ref={box}
                aria-label="Your question"
                value={question}
                invalid={empty}
                aria-describedby={empty ? `${id}-note` : undefined}
                placeholder={
                  after
                    ? 'e.g. what did Sam say about the launch date?'
                    : 'e.g. what did we decide last time about pricing?'
                }
                onChange={(event) => {
                  setQuestion(event.target.value);
                  setTried(false);
                }}
              />
              {empty && (
                <p id={`${id}-note`} className="text-xs text-danger-600">
                  Type a question first
                </p>
              )}
            </div>
            <Dictate target={box} onChange={setQuestion} />
            <Button type="submit" disabled={ask.isPending}>
              Ask
            </Button>
          </form>
          {after && (
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map(([label, text]) => (
                <Button
                  key={label}
                  size="sm"
                  variant="ghost"
                  disabled={ask.isPending}
                  onClick={() => {
                    send(text);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          <p className="text-xs text-muted">
            Claude answers in a conversation about this meeting, quoting the transcript with
            timestamps.
          </p>
        </>
      )}
      <MeetingConversations meetingId={meeting.id} />
    </section>
  );
}

/** The meeting's conversations, latest message first, each opening its thread. */
function MeetingConversations({ meetingId }: { meetingId: number }) {
  const now = useNow();
  const conversations = useQuery(listMeetingConversationsOptions({ path: { meetingId } }));
  if (conversations.isPending) {
    return <p className="text-sm text-muted">Loading the conversations…</p>;
  }
  if (conversations.isError) {
    return (
      <p role="alert" className="text-sm text-body">
        Couldn’t load the meeting’s conversations.{' '}
        <Button variant="link" onClick={() => void conversations.refetch()}>
          Try again
        </Button>
      </p>
    );
  }
  if (conversations.data.length === 0) {
    return <p className="text-sm text-muted">No conversations about this meeting yet.</p>;
  }
  return (
    <ul aria-label="Conversations about this meeting" className="flex flex-col">
      {conversations.data.map((c) => (
        <li key={c.id}>
          <Link
            to="/conversations/$conversationId"
            params={{ conversationId: String(c.id) }}
            className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm text-body hover:bg-paper-1"
          >
            <MessageSquare aria-hidden className="size-4 shrink-0 text-muted" />
            <span
              className={cn('min-w-0 flex-1 truncate', c.isUnread && 'font-semibold text-strong')}
            >
              {/* `||`, not `??`: an empty snippet would leave the link without a name. */}
              {c.title || c.snippet || 'Conversation'}
              {c.isUnread && <span className="sr-only"> (unread)</span>}
            </span>
            <span className="shrink-0 text-xs text-muted">
              {fromNow(new Date(c.lastMessageAt), now)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
