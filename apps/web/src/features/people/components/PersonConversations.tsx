import { listPersonConversationsOptions } from '@duet-lite/contract/react-query';
import type { Person } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { LoadError, Loading } from '../../../components/ui/index.ts';
import { formatAgo } from '../../../lib/format.ts';
import { NewConversation } from '../../conversations/index.ts';

/** Conversations tagged with them, and the page's one main action: starting another. */
export function PersonConversations({ person, name }: { person: Person; name: string }) {
  const heading = useId();
  const conversations = useQuery(listPersonConversationsOptions({ path: { personId: person.id } }));
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={heading} className="text-lg">
          Conversations
        </h2>
        <NewConversation
          variant="primary"
          label={`Talk about ${name}`}
          about={name}
          tags={[{ resource: 'person', resourceId: person.id }]}
        />
      </div>
      {conversations.isPending ? (
        <Loading>Loading conversations…</Loading>
      ) : !conversations.data ? (
        <LoadError
          error={conversations.error}
          what="Couldn’t load the conversations."
          onRetry={() => void conversations.refetch()}
        />
      ) : conversations.data.length === 0 ? (
        <p className="text-sm text-muted">
          None yet. Ask an agent how to approach them, or to draft something for them.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle">
          {conversations.data.map((conversation) => (
            <li key={conversation.id} className="py-2">
              <Link
                to="/conversations/$conversationId"
                params={{ conversationId: String(conversation.id) }}
                className="flex flex-col gap-0.5 outline-none focus-visible:ring-3 focus-visible:ring-focus"
              >
                <span className="text-sm text-strong underline decoration-accent-300 underline-offset-2">
                  {conversation.title ?? 'Untitled conversation'}
                </span>
                <span className="truncate text-xs text-muted">
                  {conversation.blurb}
                  {conversation.blurb && ' · '}
                  {formatAgo(conversation.lastMessageAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
