// Web addresses found in text: Markdown links with what they were called, and bare addresses.
import type { WebLink } from '@duet-lite/contract/types';

export interface Source {
  text: string;
  at: Date;
  messageId: number | null;
  documentId: number | null;
}

const MARKDOWN_LINK = /\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/g;
const BARE_URL = /https?:\/\/[^\s<>()[\]"'`]+/g;
// Punctuation that ends a sentence rather than the address.
const TRAILING = /[.,;:!?*_~]+$/;

/** Every address in the sources, newest first, each once: where it was last mentioned. */
export function webLinksIn(sources: Source[]): WebLink[] {
  const found = new Map<string, WebLink & { at: number }>();
  for (const { text, at, messageId, documentId } of sources) {
    const named = new Map<string, string>();
    for (const [, label, url] of text.matchAll(MARKDOWN_LINK)) {
      if (url && label?.trim()) named.set(url, label.trim());
    }
    for (const [match] of text.matchAll(BARE_URL)) {
      const url = match.replace(TRAILING, '');
      const seen = found.get(url);
      if (seen && seen.at >= at.getTime()) continue;
      // Re-added, so links from one source keep the order they're written in.
      found.delete(url);
      found.set(url, {
        url,
        text: named.get(url) ?? null,
        messageId,
        documentId,
        at: at.getTime(),
      });
    }
  }
  return [...found.values()]
    .sort((a, b) => b.at - a.at)
    .map(({ url, text, messageId, documentId }) => ({ url, text, messageId, documentId }));
}
