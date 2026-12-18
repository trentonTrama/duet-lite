import {
  getAgendaOptions,
  getMeetingOptions,
  listPersonActionItemsOptions,
  listTasksOptions,
  updateActionItemMutation,
} from '@duet-lite/contract/react-query';
import type { ActionItem, Person } from '@duet-lite/contract/types';
import { actionItemStatusLook } from '@duet-lite/design-system';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { Badge, Checkbox, LoadError, Loading, useToast } from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { cn } from '../../../lib/cn.ts';

const link = 'text-link underline decoration-accent-300 underline-offset-2';
const ORDER = { open: 0, done: 1, dismissed: 2 } as const;

/** A day with no time, such as 2027-03-05, in the user's words, never moved by a time zone. */
const dueDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Which meeting each action item is from, through its agenda: `meetingId` by `agendaId`. */
function useMeetingsOf(items: ActionItem[]) {
  const agendaIds = [...new Set(items.map(({ agendaId }) => agendaId))];
  const agendas = useQueries({
    queries: agendaIds.map((agendaId) => getAgendaOptions({ path: { agendaId } })),
  });
  const meetingOf = new Map(
    agendas.flatMap(({ data }) => (data ? [[data.id, data.meetingId]] : [])),
  );
  const meetingIds = [...new Set(meetingOf.values())];
  const meetings = useQueries({
    queries: meetingIds.map((meetingId) => getMeetingOptions({ path: { meetingId } })),
  });
  const titles = new Map(meetings.flatMap(({ data }) => (data ? [[data.id, data.title]] : [])));
  return (agendaId: number) => {
    const meetingId = meetingOf.get(agendaId);
    return meetingId === undefined ? undefined : { meetingId, title: titles.get(meetingId) };
  };
}

/** What they agreed to do, in every meeting: open first, each with its meeting and its TODO. */
export function PersonActionItems({ person }: { person: Person }) {
  const heading = useId();
  const items = useQuery(listPersonActionItemsOptions({ path: { personId: person.id } }));
  const sorted = [...(items.data ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const meetingOf = useMeetingsOf(sorted);
  const tasks = useQuery({ ...listTasksOptions(), enabled: sorted.some((i) => i.taskId !== null) });
  const taskTitle = (id: number) => tasks.data?.find((task) => task.id === id)?.title;
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h2 id={heading} className="text-lg">
        Action items and TODOs
      </h2>
      {items.isPending ? (
        <Loading>Loading their action items…</Loading>
      ) : !items.data ? (
        <LoadError
          error={items.error}
          what="Couldn’t load their action items."
          onRetry={() => void items.refetch()}
        />
      ) : sorted.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing yet. What they agree to do in a meeting shows up here.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle">
          {sorted.map((item) => (
            <li key={item.id}>
              <ItemRow
                item={item}
                meeting={meetingOf(item.agendaId)}
                taskTitle={item.taskId === null ? undefined : taskTitle(item.taskId)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ItemRow({
  item,
  meeting,
  taskTitle,
}: {
  item: ActionItem;
  meeting: { meetingId: number; title: string | undefined } | undefined;
  taskTitle: string | undefined;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const change = useMutation({
    ...updateActionItemMutation(),
    onSuccess: () => {
      for (const id of [
        'listPersonActionItems',
        'listMeetingActionItems',
        'getPerson',
        'listPeople',
      ])
        void queryClient.invalidateQueries({ queryKey: [{ _id: id }] });
    },
    onError: (error) => {
      toast(apiErrorMessage(error, 'Couldn’t change it.'));
    },
  });
  const dismissed = item.status === 'dismissed';
  return (
    <div
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 py-2', dismissed && 'opacity-60')}
    >
      <Checkbox
        label={
          <span className={cn('text-sm text-strong', item.status !== 'open' && 'line-through')}>
            {item.title}
          </span>
        }
        checked={item.status === 'done'}
        disabled={dismissed || change.isPending}
        onChange={(event) => {
          change.mutate({
            path: { actionItemId: item.id },
            body: { status: event.target.checked ? 'done' : 'open' },
          });
        }}
      />
      {item.dueOn && (
        <span className="font-mono text-2xs text-muted">due {dueDay(item.dueOn)}</span>
      )}
      {dismissed && (
        <Badge tone={actionItemStatusLook.dismissed.tone}>
          {actionItemStatusLook.dismissed.label}
        </Badge>
      )}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs">
        {meeting && (
          <Link
            to="/c/$meetingId"
            params={{ meetingId: String(meeting.meetingId) }}
            search={{ tab: 'action-items' }}
            className={link}
          >
            {meeting.title || 'Meeting'}
          </Link>
        )}
        {item.taskId !== null ? (
          <Link
            to="/t/$taskId"
            params={{ taskId: String(item.taskId) }}
            className="font-mono text-body underline hover:text-strong"
          >
            TODO #{item.taskId}
            {taskTitle && <span className="font-sans"> · {taskTitle}</span>}
          </Link>
        ) : (
          !dismissed && <span className="text-muted">No TODO</span>
        )}
      </div>
    </div>
  );
}
