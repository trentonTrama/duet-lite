import {
  createMeetingConversationMutation,
  listMeetingConversationsOptions,
} from '@duet-lite/contract/react-query';
import type { AgendaItem, Conversation, Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { MessageSquare } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import {
  Button,
  Dictate,
  stopDictation,
  Textarea,
  useToast,
} from '../../../../components/ui/index.ts';
import { refresh } from '../../queries.ts';
import { useCalendar } from '../../useCalendar.ts';
import { useNow } from '../../useNow.ts';
import { problem } from '../../useSync.ts';
import { phase } from '../when.ts';

/**
 * The meeting's conversations about its agenda: those tagged with one of its items, by item, and
 * those tagged with the agenda as a whole.
 */
export function useAgendaComments(meetingId: number, agendaId: number) {
  const conversations = useQuery(listMeetingConversationsOptions({ path: { meetingId } }));
  const byItem = new Map<number, Conversation[]>();
  const onAgenda: Conversation[] = [];
  for (const conversation of conversations.data ?? []) {
    for (const tag of conversation.tags) {
      // Once per item, though a conversation may quote the same item twice.
      const list = byItem.get(tag.resourceId) ?? [];
      if (tag.resource === 'agenda-item' && !list.includes(conversation)) {
        byItem.set(tag.resourceId, [...list, conversation]);
      }
      if (tag.resource === 'agenda' && tag.resourceId === agendaId) {
        if (!onAgenda.includes(conversation)) onAgenda.push(conversation);
      }
    }
  }
  return { conversations, byItem, onAgenda };
}

/** The 💬 beside an item, with how many comments it has. */
export function CommentsToggle({
  item,
  count,
  open,
  controls,
  onToggle,
}: {
  item: AgendaItem;
  count: number;
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      aria-label={
        count ? `Comments on ${item.title}: ${String(count)}` : `Comment on ${item.title}`
      }
      onClick={onToggle}
    >
      <MessageSquare aria-hidden />
      {count > 0 && <span aria-hidden>{count}</span>}
    </Button>
  );
}

/**
 * Links to conversations, each opening its thread: in the meeting's Conversations tab once it's
 * over, and on a page of its own before.
 */
export function CommentLinks({
  meeting,
  conversations,
}: {
  meeting: Meeting;
  conversations: Conversation[];
}) {
  const isOver = phase(meeting, useNow()) === 'after';
  const { search } = useCalendar();
  const look = 'block rounded-md px-2 py-1 text-sm text-body hover:bg-paper-1';
  return (
    <ul className="flex flex-col">
      {conversations.map((c) => {
        const text = (
          <>
            <span className="block truncate">{c.title || c.snippet || 'Conversation'}</span>
            {/* What came of the item, for the comments Claude leaves after the meeting. */}
            {c.title && c.snippet && (
              <span className="line-clamp-2 text-xs text-muted">{c.snippet}</span>
            )}
          </>
        );
        return (
          <li key={c.id}>
            {isOver ? (
              <Link
                to="/c/$meetingId"
                params={{ meetingId: String(meeting.id) }}
                search={{ ...search, tab: 'conversations', thread: c.id }}
                className={look}
              >
                {text}
              </Link>
            ) : (
              <Link
                to="/conversations/$conversationId"
                params={{ conversationId: String(c.id) }}
                className={look}
              >
                {text}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Today's comments on an item: its conversations, and a new one tagged with it, to comment or to
 * ask for a change to just that item.
 */
export function ItemComments({
  id,
  meeting,
  item,
  comments,
}: {
  id: string;
  meeting: Meeting;
  item: AgendaItem;
  comments: Conversation[];
}) {
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const noteId = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const client = useQueryClient();
  const toast = useToast();
  const add = useMutation({
    ...createMeetingConversationMutation(),
    onSuccess: async () => {
      setText('');
      setTried(false);
      toast('Comment added. Claude answers in it.');
      await refresh(client, /conversations?$/i);
    },
    onError: (error) => {
      toast(problem(error));
    },
  });
  const empty = tried && !text.trim();
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (!text.trim() || add.isPending) return;
    stopDictation();
    add.mutate({
      path: { meetingId: meeting.id },
      body: { body: text.trim(), tags: [{ resource: 'agenda-item', resourceId: item.id }] },
    });
  };
  return (
    <div id={id} className="ml-8 flex flex-col gap-2 border-l border-border-subtle pl-3">
      {comments.length > 0 && <CommentLinks meeting={meeting} conversations={comments} />}
      <form noValidate onSubmit={submit} className="flex flex-col gap-1">
        <Textarea
          ref={box}
          rows={2}
          // Open to write: the box is where the toggle leads.
          autoFocus
          aria-label={`New comment on ${item.title}`}
          aria-describedby={empty ? noteId : undefined}
          invalid={empty}
          value={text}
          placeholder="Comment, or ask for a change to just this item…"
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event);
          }}
        />
        {empty && (
          <p id={noteId} className="text-xs text-danger-600">
            Write a comment first
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Dictate target={box} onChange={setText} />
          <Button size="sm" type="submit" disabled={add.isPending}>
            Comment
          </Button>
        </div>
      </form>
    </div>
  );
}
