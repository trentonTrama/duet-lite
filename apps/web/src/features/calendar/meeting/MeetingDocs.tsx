import {
  getDocumentContentOptions,
  getDocumentContentQueryKey,
  listMeetingDocumentsOptions,
  listMeetingDocumentsQueryKey,
  updateDocumentMutation,
} from '@duet-lite/contract/react-query';
import type { Document, Meeting } from '@duet-lite/contract/types';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { AgendaView } from './agenda/AgendaView.tsx';
import { useAgenda } from './agenda/useAgenda.ts';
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
 * The meeting's agenda, prep, summary and transcript, a tab each. After the meeting the summary
 * opens first, as today; before it, the first there is.
 */
export function MeetingDocs({ meeting }: { meeting: Meeting }) {
  const now = useNow();
  const documents = useQuery(listMeetingDocumentsOptions({ path: { meetingId: meeting.id } }));
  const { agendas, agenda } = useAgenda(meeting.id);
  const [chosen, setChosen] = useState<string>();
  // The tab being edited, if one is: the others wait, so the edit isn't lost by switching.
  const [editing, setEditing] = useState<Kind>();
  if (documents.isPending || agendas.isPending) {
    return <p className="text-sm text-muted">Loading the documents…</p>;
  }
  if (documents.isError || agendas.isError) {
    return (
      <p role="alert" className="text-sm text-body">
        Couldn’t load the meeting’s documents.{' '}
        <Button
          variant="link"
          onClick={() => {
            void documents.refetch();
            void agendas.refetch();
          }}
        >
          Try again
        </Button>
      </p>
    );
  }
  const byKind = latestByKind(documents.data);
  if (byKind.size === 0 && !agenda) {
    return (
      <p className="text-sm text-muted">
        No agenda, prep or summary yet. Draft an agenda or prepare before the meeting, or summarize
        it after.
      </p>
    );
  }
  const kinds = [...byKind.keys()];
  const tabs: string[] = [...(agenda ? ['agenda'] : []), ...kinds];
  const first = phase(meeting, now) === 'after' && byKind.has('summary') ? 'summary' : tabs[0];
  const shown = tabs.find((t) => t === chosen) ?? first ?? 'agenda';
  const waits = (tab: string) => editing !== undefined && editing !== tab;
  return (
    <Tabs value={shown} onValueChange={setChosen}>
      <TabList label="Documents">
        {agenda && (
          <Tab value="agenda" disabled={waits('agenda')}>
            Agenda
          </Tab>
        )}
        {kinds.map((kind) => (
          <Tab key={kind} value={kind} disabled={waits(kind)}>
            {LABEL[kind]}
          </Tab>
        ))}
      </TabList>
      {agenda && (
        <TabPanel value="agenda" className="pt-3">
          <AgendaView meeting={meeting} agenda={agenda} />
        </TabPanel>
      )}
      {kinds.map((kind) => {
        const document = byKind.get(kind);
        return (
          document && (
            <TabPanel key={kind} value={kind} className="pt-3">
              {/* Keyed by kind: a newer file of the kind arriving mid-edit shows as a change. */}
              <DocumentView
                key={kind}
                meetingId={meeting.id}
                document={document}
                editing={editing === kind}
                onEditing={(on) => {
                  setEditing(on ? kind : undefined);
                }}
              />
            </TabPanel>
          )
        );
      })}
    </Tabs>
  );
}

function DocumentView({
  meetingId,
  document,
  editing,
  onEditing,
}: {
  meetingId: number;
  document: Document;
  editing: boolean;
  onEditing: (on: boolean) => void;
}) {
  const content = useQuery({
    ...getDocumentContentOptions({ path: { documentId: document.id } }),
    enabled: document.isText,
    // A newer file keeps the old text on screen while it loads, so an open editor stays.
    placeholderData: keepPreviousData,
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
        meetingId={meetingId}
        document={document}
        saved={content.data}
        onDone={() => {
          onEditing(false);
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
            onEditing(true);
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
  meetingId,
  document,
  saved,
  onDone,
}: {
  meetingId: number;
  document: Document;
  saved: string;
  onDone: () => void;
}) {
  const { draft, setDraft, edited, changedElsewhere, discard } = useDraft(saved);
  const [conflict, setConflict] = useState(false);
  // The file's time when the text in the box was last its saved copy: what the edit started from.
  // Not the live document's, which a change from Claude moves on, and saving would then win.
  const [seen, setSeen] = useState(document.updatedAt);
  if (!edited && seen !== document.updatedAt) setSeen(document.updatedAt);
  const client = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    ...updateDocumentMutation(),
    onSuccess: async (updated) => {
      client.setQueryData(getDocumentContentQueryKey({ path: { documentId: document.id } }), draft);
      // Its new time at once, so editing again straight away doesn't meet its own save.
      client.setQueryData(
        listMeetingDocumentsQueryKey({ path: { meetingId } }),
        (list: Document[] | undefined) =>
          list?.map((d) => (d.id === document.id ? { ...d, ...updated } : d)),
      );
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
  const held = save.isPending || conflict || changedElsewhere;
  const submit = () => {
    if (held) return;
    save.mutate({
      path: { documentId: document.id },
      body: { content: draft, lastSeenAt: seen },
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
        <Button size="sm" disabled={held} onClick={submit}>
          Save
        </Button>
      </div>
    </div>
  );
}
