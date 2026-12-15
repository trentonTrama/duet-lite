import type { Conversation } from '@duet-lite/contract/types';
import { Link } from '@tanstack/react-router';
import { MoreHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, IconButton, Menu, MenuItem, ToggleTag } from '../../../components/ui/index.ts';
import { plainText, replies, threadSummary } from '../../../lib/posts.ts';
import { useArchive, useConversations } from '../hooks/useConversations.ts';
import { shortWhen } from '../lib/time.ts';
import { NewConversation } from './NewConversation.tsx';

/**
 * The sidebar's list on the Conversations section, like Slack's: the latest first, unread ones in
 * bold with a dot. Archived ones are behind a filter, where each can be moved back.
 */
export function ConversationList() {
  const [archived, setArchived] = useState(false);
  const conversations = useConversations(archived);
  // An archived row leaves the list with the menu that had focus, so focus comes back here.
  const section = useRef<HTMLElement>(null);
  const refocus = () => section.current?.focus();
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-labelledby="conversation-list"
      className="flex flex-col outline-none"
    >
      <div className="px-4 pt-3">
        <NewConversation />
      </div>
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <h2
          id="conversation-list"
          className="font-mono text-2xs tracking-caps text-muted uppercase"
        >
          {archived ? 'Archived' : 'Conversations'}
        </h2>
        <ToggleTag
          selected={archived}
          onClick={() => {
            setArchived(!archived);
          }}
        >
          Archived
        </ToggleTag>
      </div>
      {conversations.isPending ? (
        <p className="px-4 py-2 text-sm text-muted">Loading conversations…</p>
      ) : conversations.isError ? (
        <div role="alert" className="flex items-center gap-3 px-4 py-2 text-sm text-danger-600">
          Couldn’t load the conversations.
          <Button
            size="sm"
            onClick={() => {
              void conversations.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : conversations.data.length === 0 ? (
        <p className="px-4 py-2 text-sm text-muted">
          {archived ? 'Nothing archived.' : 'No conversations yet.'}
        </p>
      ) : (
        <ul className="pb-2">
          {conversations.data.map((conversation) => (
            <Row key={conversation.id} conversation={conversation} onMoved={refocus} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ conversation, onMoved }: { conversation: Conversation; onMoved: () => void }) {
  const archive = useArchive(onMoved);
  const { id, isUnread, isArchived, snippet, replyCount, lastMessageAt } = conversation;
  const { title } = threadSummary(conversation);
  return (
    <li className="group relative">
      <Link
        to="/conversations/$conversationId"
        params={{ conversationId: String(id) }}
        className="flex flex-col gap-0.5 py-2 pr-12 pl-4 outline-none [transition:var(--transition-control)] hover:bg-paper-0 focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-inset aria-[current=page]:bg-paper-0"
      >
        <span className="flex items-center gap-2">
          {isUnread && <span aria-hidden className="size-2 shrink-0 rounded-full bg-ink-900" />}
          <span
            className={`min-w-0 flex-1 truncate text-sm ${isUnread ? 'font-semibold text-strong' : 'text-body'}`}
          >
            {title}
            {isUnread && <span className="sr-only">, unread</span>}
          </span>
          <time dateTime={lastMessageAt} className="font-mono text-2xs text-muted uppercase">
            {shortWhen(lastMessageAt)}
          </time>
        </span>
        {snippet && (
          <span className="flex gap-2 text-xs text-muted">
            <span className="min-w-0 flex-1 truncate">{plainText(snippet)}</span>
            <span className="shrink-0">{replies(replyCount)}</span>
          </span>
        )}
      </Link>
      <div className="absolute top-1.5 right-2">
        <Menu
          align="end"
          trigger={(props) => (
            <IconButton {...props} size="sm" label={`More for ${title}`}>
              <MoreHorizontal />
            </IconButton>
          )}
        >
          <MenuItem
            onSelect={() => {
              archive(id, !isArchived);
            }}
          >
            {isArchived ? 'Move back to the list' : 'Archive'}
          </MenuItem>
        </Menu>
      </div>
    </li>
  );
}
