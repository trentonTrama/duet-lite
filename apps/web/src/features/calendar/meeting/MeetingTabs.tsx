import { listMeetingDocumentsOptions } from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { Button, Tab, TabList, TabPanel, Tabs } from '../../../components/ui/index.ts';
import { Artifacts } from '../../artifacts/index.ts';
import { calendarSearch } from '../useCalendar.ts';
import { useNow } from '../useNow.ts';
import { ActionItems } from './actions/ActionItems.tsx';
import { useActionItems } from './actions/useActionItems.ts';
import { AgendaView } from './agenda/AgendaView.tsx';
import { useAgenda } from './agenda/useAgenda.ts';
import { DocumentView, KINDS, LABEL, latestByKind, type Kind } from './MeetingDocs.tsx';
import { artifactHref, meetingSearch, meetingTabs, type MeetingTab } from './meetingSearch.ts';
import { MeetingThreads } from './MeetingThreads.tsx';
import { phase } from './when.ts';

const NAMES: Record<MeetingTab, string> = {
  ...LABEL,
  agenda: 'Agenda',
  'action-items': 'Action items',
  conversations: 'Conversations',
  artifacts: 'Artifacts',
};

/**
 * Everything the meeting keeps, a tab each: its agenda, prep, summary and transcript, what it
 * agreed to do, its conversations once it's over, and its artifacts. The open tab is in the address. With none there, the first one
 * opens: the summary once the meeting is over and has one, and the agenda otherwise.
 */
export function MeetingTabs({ meeting }: { meeting: Meeting }) {
  const now = useNow();
  const search = meetingSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  const documents = useQuery(listMeetingDocumentsOptions({ path: { meetingId: meeting.id } }));
  const { agendas, agenda } = useAgenda(meeting.id);
  const items = useActionItems(meeting.id);
  // The document being edited, if one is: the other tabs wait, so the edit isn't lost by switching.
  const [editing, setEditing] = useState<Kind>();
  // Which tab opens first hangs on the documents, so they're waited for, unless the address
  // already names a tab that doesn't show them.
  const tabsAlone = ['action-items', 'conversations', 'artifacts'];
  const waitsForDocuments = !tabsAlone.includes(search.tab ?? '');
  if (waitsForDocuments && (documents.isPending || agendas.isPending)) {
    return <p className="text-sm text-muted">Loading the documents…</p>;
  }
  if (waitsForDocuments && (documents.isError || agendas.isError)) {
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
  const byKind = latestByKind(documents.data ?? []);
  const kinds = KINDS.filter((kind) => byKind.has(kind));
  const tabs = meetingTabs(kinds, phase(meeting, now) === 'after');
  // A tab the address names but this meeting doesn't have, such as a shared link to its prep
  // from before the prep was replaced, opens the first one instead.
  const shown = tabs.find((t) => t === search.tab) ?? tabs[0];
  const waits = (tab: MeetingTab) => editing !== undefined && editing !== tab;
  const counts: Partial<Record<MeetingTab, number | undefined>> = {
    'action-items': items.data?.filter((item) => item.status === 'open').length,
    artifacts: documents.data?.length,
  };
  const select = (value: string) => {
    const tab = tabs.find((t) => t === value);
    void navigate({
      to: '/c/$meetingId',
      params: { meetingId: String(meeting.id) },
      // The calendar's week or filter stays; an artifact open on another visit doesn't.
      search: { ...calendarSearch(search), tab },
      replace: true,
    });
  };
  return (
    <Tabs value={shown} onValueChange={select}>
      <TabList label="Meeting">
        {tabs.map((tab) => (
          <Tab key={tab} value={tab} count={counts[tab]} disabled={waits(tab)}>
            {NAMES[tab]}
          </Tab>
        ))}
      </TabList>
      <TabPanel value="agenda" className="pt-3">
        {!agendas.isSuccess ? (
          <p className="text-sm text-muted">Loading the agenda…</p>
        ) : agenda ? (
          <AgendaView meeting={meeting} agenda={agenda} />
        ) : kinds.length === 0 ? (
          <p className="text-sm text-muted">
            No agenda, prep or summary yet. Draft an agenda or prepare before the meeting, or
            summarize it after.
          </p>
        ) : (
          <p className="text-sm text-muted">No agenda yet.</p>
        )}
      </TabPanel>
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
      <TabPanel value="action-items" className="pt-3">
        <ActionItems meeting={meeting} />
      </TabPanel>
      {tabs.includes('conversations') && (
        <TabPanel value="conversations" className="pt-3">
          <MeetingThreads meeting={meeting} linked={search.thread} />
        </TabPanel>
      )}
      <TabPanel value="artifacts" className="pt-3">
        <Artifacts
          owner={{ meetingId: meeting.id }}
          name={search.a ?? null}
          href={(name) => artifactHref(meeting.id, calendarSearch(search), name)}
          quiet
        />
      </TabPanel>
    </Tabs>
  );
}
