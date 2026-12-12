import {
  getDocumentContentOptions,
  getDocumentContentQueryKey,
  listMeetingDocumentsOptions,
  updateDocumentMutation,
} from '@duet-lite/contract/react-query';
import type { Document, Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import {
  Button,
  Markdown,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { refresh } from '../queries.ts';
import { useNow } from '../useNow.ts';
import { problem } from '../useSync.ts';
import { phase } from './when.ts';

const KINDS = ['prep', 'summary', 'transcript'] as const;
type Kind = (typeof KINDS)[number];
const LABEL: Record<Kind, string> = { prep: 'Prep', summary: 'Summary', transcript: 'Transcript' };

/** The newest document of each kind the meeting has, in today's order. */
export function latestByKind(documents: Document[]): Map<Kind, Document> {
  const found = new Map<Kind, Document>();
  const newest = [...documents].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  for (const document of newest) {
    const kind = KINDS.find((k) => k === document.kind);
    if (kind && !found.has(kind)) found.set(kind, document);
  }
  return new Map(KINDS.flatMap((k) => (found.has(k) ? [[k, found.get(k) as Document]] : [])));
}

/**
 * The meeting's prep, summary and transcript, a tab each. After the meeting the summary opens
 * first, as today; before it, the prep.
 */
export function MeetingDocs({ meeting }: { meeting: Meeting }) {
  const now = useNow();
  const documents = useQuery(listMeetingDocumentsOptions({ path: { meetingId: meeting.id } }));
  const [chosen, setChosen] = useState<string>();
  if (documents.isPending) return <p className="text-sm text-muted">Loading the documents…</p>;
  if (documents.isError) {
    return (
      <p role="alert" className="text-sm text-body">
        Couldn’t load the meeting’s documents.{' '}
        <Button variant="link" onClick={() => void documents.refetch()}>
          Try again
        </Button>
      </p>
    );
  }
  const byKind = latestByKind(documents.data);
  if (byKind.size === 0) {
    return (
      <p className="text-sm text-muted">
        No prep or summary yet. Prepare before the meeting, or summarize it after.
      </p>
    );
  }
  const kinds = [...byKind.keys()];
  const first = phase(meeting, now) === 'after' && byKind.has('summary') ? 'summary' : kinds[0];
  const shown = kinds.find((k) => k === chosen) ?? first ?? 'prep';
  return (
    <Tabs value={shown} onValueChange={setChosen}>
      <TabList label="Documents">
        {kinds.map((kind) => (
          <Tab key={kind} value={kind}>
            {LABEL[kind]}
          </Tab>
        ))}
      </TabList>
      {kinds.map((kind) => {
        const document = byKind.get(kind);
        return (
          document && (
            <TabPanel key={kind} value={kind} className="pt-3">
              <DocumentView key={document.id} document={document} />
            </TabPanel>
          )
        );
      })}
    </Tabs>
  );
}

function DocumentView({ document }: { document: Document }) {
  const [editing, setEditing] = useState(false);
  const content = useQuery({
    ...getDocumentContentOptions({ path: { documentId: document.id } }),
    enabled: document.isText,
  });
  if (!document.isText) {
    return <p className="text-sm text-muted">{document.name} can’t be shown here.</p>;
  }
  if (content.isPending) return <p className="text-sm text-muted">Loading {document.name}…</p>;
  if (content.isError) {
    return (
      <p role="alert" className="text-sm text-body">
        Couldn’t load {document.name}.{' '}
        <Button variant="link" onClick={() => void content.refetch()}>
          Try again
        </Button>
      </p>
    );
  }
  if (editing) {
    return (
      <DocumentEditor
        document={document}
        saved={content.data}
        onDone={() => {
          setEditing(false);
        }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setEditing(true);
          }}
        >
          <Pencil aria-hidden />
          Edit
        </Button>
      </div>
      <Markdown headingStart={2}>{content.data}</Markdown>
    </div>
  );
}

/** Markdown, as today: ⌘↵ saves and Esc cancels. Claude may change the file meanwhile. */
function DocumentEditor({
  document,
  saved,
  onDone,
}: {
  document: Document;
  saved: string;
  onDone: () => void;
}) {
  const { draft, setDraft, changedElsewhere, discard } = useDraft(saved);
  const [conflict, setConflict] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    ...updateDocumentMutation(),
    onSuccess: async () => {
      client.setQueryData(getDocumentContentQueryKey({ path: { documentId: document.id } }), draft);
      onDone();
      await refresh(client, /documents?$|documentcontent$/i);
    },
    onError: (error) => {
      // Changed on disk since this edit began: saving would lose that change.
      if ((error as { error?: { code?: string } } | null)?.error?.code === 'conflict') {
        setConflict(true);
        return;
      }
      toast(problem(error));
    },
  });
  const submit = () => {
    save.mutate({
      path: { documentId: document.id },
      body: { content: draft, lastSeenAt: document.updatedAt },
    });
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onDone();
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {(changedElsewhere || conflict) && (
        <p role="alert" className="text-sm text-body">
          {document.name} changed while you were editing.{' '}
          <Button
            variant="link"
            onClick={() => {
              discard();
              setConflict(false);
              void refresh(client, /documents?$|documentcontent$/i);
            }}
          >
            Take the new version
          </Button>
        </p>
      )}
      <Textarea
        mono
        rows={18}
        aria-label={`Edit ${document.name}`}
        value={draft}
        spellCheck
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onKeyDown={keys}
      />
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted">Markdown · ⌘↵ saves · Esc cancels</span>
        <span className="flex-1" />
        <Button size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" disabled={save.isPending || conflict} onClick={submit}>
          Save
        </Button>
      </div>
    </div>
  );
}
