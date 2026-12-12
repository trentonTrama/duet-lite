import type { Document } from '@duet-lite/contract/types';
import { Markdown } from '../../../components/ui/index.ts';
import { artifactType, formatSize, parseTable } from '../format.ts';
import { contentUrl } from '../hooks/useArtifacts.ts';

const pre =
  'overflow-x-auto rounded-md bg-card p-4 font-mono text-xs whitespace-pre-wrap text-body';
const frame = 'h-[70vh] w-full rounded-md border border-border-subtle bg-card';

/**
 * A file as it should look: Markdown rendered, CSV and TSV as a table, JSON pretty-printed,
 * images and PDFs shown, HTML in a sandboxed frame, anything else as plain text. `content` is
 * the text of a text file; files that aren't text are loaded by the browser from their address.
 */
export function ArtifactBody({ document, content }: { document: Document; content: string }) {
  const type = artifactType(document);
  const url = contentUrl(document);
  switch (type) {
    case 'image':
      return <img src={url} alt={document.name} className="max-w-full rounded-md" />;
    case 'pdf':
      // Not sandboxed: the browser's PDF viewer won't run in a sandbox. The API sends the file
      // with its own type, `nosniff` and a policy that stops scripts, so it can't be a page.
      return <iframe src={url} title={document.name} className={frame} />;
    case 'html':
      // An empty sandbox: no scripts, no forms, no popups, and an origin of its own, so the page
      // can't reach the app, its storage or its token.
      return <iframe src={url} title={document.name} sandbox="" className={frame} />;
    case 'binary':
      return (
        <p className="text-sm text-muted">
          Binary file ({formatSize(document.size)}).{' '}
          <a href={url} download={document.name} className="text-link underline">
            Download
          </a>
        </p>
      );
    case 'markdown':
      return <Markdown>{content}</Markdown>;
    case 'csv':
    case 'tsv':
      return <Table rows={parseTable(content, type === 'tsv' ? '\t' : ',')} />;
    case 'json':
      return <pre className={pre}>{prettyJson(content)}</pre>;
    case 'text':
      return <pre className={pre}>{content}</pre>;
  }
}

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    // Not valid JSON: show it as it is, as today.
    return text;
  }
}

function Table({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows;
  if (!head) return <p className="text-sm text-muted">Empty file</p>;
  return (
    <div className="overflow-x-auto rounded-md border border-border-subtle bg-card">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="bg-paper-1">
          <tr>
            {head.map((cell, i) => (
              <th
                key={i}
                scope="col"
                className="border-b border-border px-3 py-2 font-mono text-2xs tracking-caps text-muted uppercase"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, r) => (
            <tr key={r} className="border-b border-border-subtle last:border-0">
              {row.map((cell, c) => (
                <td key={c} className="px-3 py-1.5 text-body">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
