import { getAgentOptions, getMessageOptions } from '@duet-lite/contract/react-query';
import type { Document } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import { Button, useToast } from '../../../components/ui/index.ts';
import { Notice } from '../components/Notice.tsx';
import { ago } from '../format.ts';
import {
  errorMessage,
  useArtifactList,
  useCreateArtifact,
  useSaveArtifact,
  type ArtifactOwner,
} from '../hooks/useArtifacts.ts';
import { hostOf, linksMarkdown, shortUrl, useWebLinks, type CollectedLink } from './useWebLinks.ts';

const FILE = 'links.md';
const sourceLink = 'underline decoration-border-strong underline-offset-2 hover:text-strong';

export type LinksProps = {
  owner: ArtifactOwner;
  /** The address of an artifact by name, where a link was found or links.md is saved. */
  artifactHref: (name: string) => string;
};

/**
 * The web links found in a TODO's, meeting's or conversation's messages and artifacts, newest
 * first, each with where it came from, as today's Links tab.
 */
export function Links({ owner, artifactHref }: LinksProps) {
  const links = useWebLinks(owner);
  const documents = useArtifactList(owner);
  const create = useCreateArtifact(owner);
  const save = useSaveArtifact();
  const toast = useToast();
  const list = links.data ?? [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(linksMarkdown(list));
      toast('Links copied');
    } catch {
      toast('Couldn’t copy the links');
    }
  };
  const saveFile = async () => {
    const content = linksMarkdown(list);
    const existing = documents.data?.find((document) => document.name === FILE);
    try {
      // Today's button writes over links.md if it's there.
      if (existing)
        await save.mutateAsync({ path: { documentId: existing.id }, body: { content } });
      else await create.mutateAsync({ name: FILE, content });
      window.location.hash = artifactHref(FILE);
    } catch (error) {
      toast(errorMessage(error, `Couldn’t save ${FILE}`));
    }
  };

  if (links.isPending) return <Notice busy>Loading links…</Notice>;
  if (links.isError)
    return (
      <Notice
        action={
          <Button size="sm" onClick={() => void links.refetch()}>
            Try again
          </Button>
        }
      >
        Couldn’t load the links.
      </Notice>
    );
  if (list.length === 0)
    return (
      <Notice>
        No links yet. Any web address in {'taskId' in owner ? 'the description, ' : ''}the
        conversations or an artifact shows up here.
      </Notice>
    );

  return (
    <section aria-label="Links" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted">
          Collected from {'taskId' in owner ? 'the description, ' : ''}conversations and artifacts.
        </p>
        <Button size="sm" onClick={() => void copy()}>
          Copy as Markdown
        </Button>
        <Button
          size="sm"
          variant="primary"
          // Whether links.md is there decides between writing over it and making it.
          disabled={create.isPending || save.isPending || !documents.isSuccess}
          onClick={() => void saveFile()}
        >
          Save as {FILE}
        </Button>
      </div>
      <ul className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-card shadow-sm">
        {list.map((link) => (
          <Row
            key={link.url}
            link={link}
            owner={owner}
            documents={documents.data ?? []}
            artifactHref={artifactHref}
          />
        ))}
      </ul>
    </section>
  );
}

// Only the web and email open from here: a `javascript:` address in Claude's text stays text.
const opens = (url: string) => /^(https?:|mailto:)/i.test(url);

function Row({
  link,
  owner,
  documents,
  artifactHref,
}: {
  link: CollectedLink;
  owner: ArtifactOwner;
  documents: Document[];
  artifactHref: (name: string) => string;
}) {
  const title = (
    <>
      <span className="block truncate text-sm font-medium text-strong">
        {link.text ?? shortUrl(link.url)}
      </span>
      <span className="block truncate font-mono text-2xs text-muted">{hostOf(link.url)}</span>
    </>
  );
  return (
    <li className="px-4 py-2.5">
      {opens(link.url) ? (
        <a
          href={link.url}
          // The web opens apart from the app; email opens the mail app, with no tab left behind.
          {...(/^https?:/i.test(link.url) && { target: '_blank', rel: 'noopener noreferrer' })}
          className="block rounded-xs outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          {title}
        </a>
      ) : (
        <div>{title}</div>
      )}
      <p className="mt-1 text-xs text-muted">
        from{' '}
        {link.from.map((source, i) => (
          <Fragment key={`${String(source.messageId)}-${String(source.documentId)}`}>
            {i > 0 && ', '}
            {source.documentId !== null ? (
              <DocumentSource
                document={documents.find((document) => document.id === source.documentId)}
                artifactHref={artifactHref}
              />
            ) : source.messageId !== null ? (
              <MessageSource messageId={source.messageId} owner={owner} />
            ) : (
              'the description'
            )}
          </Fragment>
        ))}
      </p>
    </li>
  );
}

function DocumentSource({
  document,
  artifactHref,
}: {
  document: Document | undefined;
  artifactHref: (name: string) => string;
}) {
  if (!document) return <>an artifact</>;
  return (
    <a href={artifactHref(document.name)} className={sourceLink}>
      {document.name}
    </a>
  );
}

/** Who wrote the message and when, linked to its conversation, as today's "Claude · 2h ago". */
function MessageSource({ messageId, owner }: { messageId: number; owner: ArtifactOwner }) {
  const message = useQuery(getMessageOptions({ path: { messageId } }));
  const agentId = message.data?.agentId ?? null;
  const agent = useQuery({
    ...getAgentOptions({ path: { agentId: agentId ?? 0 } }),
    enabled: agentId !== null,
  });
  if (!message.data) return <>a message</>;
  const { author, conversationId, createdAt } = message.data;
  const who =
    author === 'user' ? 'You' : author === 'system' ? 'duet-lite' : (agent.data?.name ?? 'Claude');
  const href =
    'taskId' in owner
      ? `#/t/${String(owner.taskId)}/c/${String(conversationId)}`
      : `#/conversations/${String(conversationId)}`;
  return (
    <a href={href} className={sourceLink}>
      {who} · {ago(createdAt)}
    </a>
  );
}
