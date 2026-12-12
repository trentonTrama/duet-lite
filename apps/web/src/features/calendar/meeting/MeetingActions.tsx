import {
  getRunOptions,
  listMeetingDocumentsOptions,
  listMeetingRunsOptions,
  updateRunMutation,
} from '@duet-lite/contract/react-query';
import type { Meeting, MeetingRunCreate } from '@duet-lite/contract/types';
import { runStatusLook } from '@duet-lite/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListOrdered, Mic, NotebookPen, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, Tooltip, useToast } from '../../../components/ui/index.ts';
import { refresh } from '../queries.ts';
import { useNow } from '../useNow.ts';
import { problem } from '../useSync.ts';
import { useAgenda } from './agenda/useAgenda.ts';
import { PasteTranscript } from './PasteTranscript.tsx';
import { useMeetingRun } from './useMeetingRun.ts';
import { phase } from './when.ts';

/**
 * Today's buttons for a meeting: **Draft agenda** while it has none, **Prepare** before it,
 * **Pull transcript & summarize** after, the one that fits the time as the main action. While Claude works on it, what it's doing and
 * **Stop** take their place.
 */
export function MeetingActions({ meeting }: { meeting: Meeting }) {
  const now = useNow();
  const at = phase(meeting, now);
  const run = useMeetingRun();
  const documents = useQuery(listMeetingDocumentsOptions({ path: { meetingId: meeting.id } }));
  const has = (kind: string) => documents.data?.some((d) => d.kind === kind) ?? false;
  // Known to have none: then drafting one comes first before the meeting, as today.
  const { agendas } = useAgenda(meeting.id);
  const noAgenda = agendas.isSuccess && agendas.data.length === 0;
  const main = at !== 'before' ? 'summary' : noAgenda ? 'agenda' : 'prep';
  const start = (kind: MeetingRunCreate['kind']) => {
    run.mutate({ path: { meetingId: meeting.id }, body: { kind } });
  };

  if (meeting.activeRunId !== null) return <ActiveRun runId={meeting.activeRunId} />;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {noAgenda && (
          <Tooltip content="Claude drafts a time-boxed agenda you can change and improve">
            <Button
              size="sm"
              variant={main === 'agenda' ? 'primary' : 'secondary'}
              disabled={run.isPending}
              onClick={() => {
                start('agenda');
              }}
            >
              <ListOrdered aria-hidden />
              Draft agenda
            </Button>
          </Tooltip>
        )}
        <Button
          size="sm"
          variant={main === 'prep' ? 'primary' : 'secondary'}
          disabled={run.isPending}
          onClick={() => {
            start('prep');
          }}
        >
          {has('prep') ? <RefreshCw aria-hidden /> : <NotebookPen aria-hidden />}
          {has('prep') ? 'Update prep' : 'Prepare'}
        </Button>
        <Tooltip
          content={at === 'before' ? 'After the meeting' : 'Find the recording and summarize it'}
        >
          <Button
            size="sm"
            variant={main === 'summary' ? 'primary' : 'secondary'}
            disabled={run.isPending}
            onClick={() => {
              start('summary');
            }}
          >
            {has('summary') ? <RefreshCw aria-hidden /> : <Mic aria-hidden />}
            {has('summary') ? 'Summarize again' : 'Pull transcript & summarize'}
          </Button>
        </Tooltip>
        <PasteTranscript meetingId={meeting.id} />
      </div>
      <LastRun meetingId={meeting.id} />
    </div>
  );
}

/** The design system's active run: a recessed bar, an info dot, what it's doing and Stop. */
function ActiveRun({ runId }: { runId: number }) {
  const client = useQueryClient();
  const toast = useToast();
  const run = useQuery(getRunOptions({ path: { runId } }));
  const stop = useMutation({
    ...updateRunMutation(),
    onSuccess: () => refresh(client, /meetings?$|runs?$/i),
    onError: (error) => {
      toast(problem(error));
    },
  });
  const status = run.data?.status ?? 'running';
  // Ended, before the meeting heard: nothing to stop. The buttons come back with it.
  if (status !== 'running' && status !== 'queued') return null;
  const look = runStatusLook[status];
  return (
    <Card variant="sunk" padding="none" className="flex items-center gap-3 px-3 py-2" role="status">
      <Badge tone={look.tone} dot={look.dot}>
        {look.label}
      </Badge>
      <span className="min-w-0 flex-1 truncate text-sm text-body">
        {run.data?.activity ?? 'Working…'}
      </span>
      <Button
        size="sm"
        variant="ghost"
        disabled={stop.isPending}
        onClick={() => {
          stop.mutate({ path: { runId }, body: { status: 'stopped' } });
        }}
      >
        Stop
      </Button>
    </Card>
  );
}

/** Why the last run didn't finish, until the next one. */
function LastRun({ meetingId }: { meetingId: number }) {
  const runs = useQuery(listMeetingRunsOptions({ path: { meetingId } }));
  const last = runs.data?.reduce<(typeof runs.data)[number] | undefined>(
    (latest, run) =>
      !latest || Date.parse(run.createdAt) > Date.parse(latest.createdAt) ? run : latest,
    undefined,
  );
  if (!last || (last.status !== 'failed' && last.status !== 'interrupted')) return null;
  return (
    <p role="alert" className="text-sm text-danger-600">
      Claude’s last run {last.status === 'failed' ? 'failed' : 'was interrupted'}
      {last.error ? `: ${last.error}` : '.'}
    </p>
  );
}
