import {
  listConversationWebLinks,
  listMeetingWebLinks,
  listTaskWebLinks,
} from '@duet-lite/contract';
import {
  listConversationWebLinksQueryKey,
  listMeetingWebLinksQueryKey,
  listTaskWebLinksQueryKey,
} from '@duet-lite/contract/react-query';
import type { WebLink } from '@duet-lite/contract/types';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import type { ArtifactOwner } from '../hooks/useArtifacts.ts';

/** One address, with every place it was found: the API lists each place apart. */
export type CollectedLink = {
  url: string;
  text: string | null;
  from: { messageId: number | null; documentId: number | null }[];
};

/** Groups the API's links by address, keeping its order, newest first. */
export function collect(links: WebLink[]): CollectedLink[] {
  const byUrl = new Map<string, CollectedLink>();
  for (const { url, text, messageId, documentId } of links) {
    const link = byUrl.get(url) ?? { url, text: null, from: [] };
    link.text ??= text;
    if (!link.from.some((each) => each.messageId === messageId && each.documentId === documentId))
      link.from.push({ messageId, documentId });
    byUrl.set(url, link);
  }
  return [...byUrl.values()];
}

/** The web links found in a TODO's, meeting's or conversation's text, by address. */
export function useWebLinks(owner: ArtifactOwner) {
  const queryKey: QueryKey =
    'taskId' in owner
      ? listTaskWebLinksQueryKey({ path: owner })
      : 'meetingId' in owner
        ? listMeetingWebLinksQueryKey({ path: owner })
        : listConversationWebLinksQueryKey({ path: owner });
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const options = { signal, throwOnError: true } as const;
      const { data } =
        'taskId' in owner
          ? await listTaskWebLinks({ ...options, path: owner })
          : 'meetingId' in owner
            ? await listMeetingWebLinks({ ...options, path: owner })
            : await listConversationWebLinks({ ...options, path: owner });
      return data;
    },
    select: collect,
  });
}

// In angle brackets, so a `)` or a space in the address can't end the link early; the few
// characters that would end those are encoded.
const destination = (url: string) =>
  `<${url.replace(/[<> ]/g, (char) => encodeURIComponent(char))}>`;

/** The list as Markdown, as today's "Copy as Markdown" and "Save as links.md" write it. */
export const linksMarkdown = (links: CollectedLink[]) =>
  `# Links\n\n${links
    .map((link) => `- [${(link.text ?? link.url).replace(/[[\]]/g, '')}](${destination(link.url)})`)
    .join('\n')}\n`;

/** `example.com/venues` from `https://www.example.com/venues`, as today's list shows a link. */
export const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '');

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
