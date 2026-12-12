import type { Document } from '@duet-lite/contract/types';

/** `720 B`, `1.2 KB`, `3.4 MB`, as today's list shows a file's size. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** `just now`, `5m ago`, `3h ago`, `2d ago`, then the date: today's way of saying when. */
export function ago(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${String(Math.floor(seconds / 60))}m ago`;
  if (seconds < 86_400) return `${String(Math.floor(seconds / 3600))}h ago`;
  if (seconds < 7 * 86_400) return `${String(Math.floor(seconds / 86_400))}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export type ArtifactType =
  'markdown' | 'csv' | 'tsv' | 'json' | 'html' | 'image' | 'pdf' | 'text' | 'binary';

const extension = (name: string) => /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/**
 * How to show a file: by its media type, then its extension, as a file Claude saved may come
 * with a generic type.
 */
export function artifactType({ name, mediaType, isText }: Document): ArtifactType {
  const media = mediaType.split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = extension(name);
  if (media.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext))
    return 'image';
  // Only by its type, never its name: a PDF's frame has no sandbox, so an HTML file called
  // `x.pdf` must not get one.
  if (media === 'application/pdf') return 'pdf';
  if (!isText) return 'binary';
  if (media === 'text/html' || ext === 'html' || ext === 'htm') return 'html';
  if (media === 'text/markdown' || ext === 'md' || ext === 'markdown') return 'markdown';
  if (media === 'text/csv' || ext === 'csv') return 'csv';
  if (media === 'text/tab-separated-values' || ext === 'tsv') return 'tsv';
  if (media === 'application/json' || ext === 'json') return 'json';
  return 'text';
}

/** Whether a file is shown from its text, which HTML isn't: it's loaded in its frame. */
export const showsText = (document: Document) =>
  document.isText && artifactType(document) !== 'html';

/**
 * Rows from CSV or TSV: quoted cells may hold the separator, quotes (doubled) and line breaks,
 * as today's viewer reads them.
 */
export function parseTable(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * A new artifact's name as typed: no leading slash, and `.md` when it has no extension, as
 * today. Null when there's nothing to name it.
 */
export function newArtifactName(typed: string): string | null {
  const name = typed.trim().replace(/^\/+/, '');
  if (!name) return null;
  return /\.\w+$/.test(name) ? name : `${name}.md`;
}

/** What a new Markdown file starts with: its name as a heading, as today. */
export function starterContent(name: string): string {
  if (!/\.md$/i.test(name)) return '';
  const base = name.replace(/^.*\//, '').replace(/\.md$/i, '').replace(/[-_]/g, ' ');
  return `# ${base}\n\n`;
}
