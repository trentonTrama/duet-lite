import type { Agenda, Meeting } from '@duet-lite/contract/types';
import { useRef, useState, type SyntheticEvent } from 'react';
import { Button, Dictate, Input, stopDictation } from '../../../../components/ui/index.ts';
import { useMeetingRun } from '../useMeetingRun.ts';
import { CommentLinks, useAgendaComments } from './AgendaComments.tsx';
import { AgendaItemRow, ItemForm } from './AgendaItemRow.tsx';
import { useAgenda, useAgendaChanges } from './useAgenda.ts';

/** How the items' minutes sit against the meeting's length. */
export function timeBudget(minutes: (number | null)[], meeting: Meeting): string | null {
  const planned = minutes.reduce<number>((sum, m) => sum + (m ?? 0), 0);
  const length = Math.round((Date.parse(meeting.endsAt) - Date.parse(meeting.startsAt)) / 60_000);
  if (planned === 0 || meeting.isAllDay) return null;
  if (planned > length)
    return `${String(planned)} of ${String(length)} minutes: ${String(planned - length)} over`;
  return `${String(planned)} of ${String(length)} minutes`;
}

/** The agenda, as today: what it's for, the items in order, and asking Claude to improve it. */
export function AgendaView({ meeting, agenda }: { meeting: Meeting; agenda: Agenda }) {
  const { items } = useAgenda(meeting.id);
  const { conversations, byItem, onAgenda } = useAgendaComments(meeting.id, agenda.id);
  return (
    <div className="flex flex-col gap-3">
      <Goal agenda={agenda} />
      {items.isPending && <p className="text-sm text-muted">Loading the items…</p>}
      {items.isError && (
        <p role="alert" className="text-sm text-body">
          Couldn’t load the agenda’s items.{' '}
          <Button variant="link" onClick={() => void items.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {items.data && (
        <>
          {items.data.length === 0 ? (
            <p className="text-sm text-muted">No items yet. Add one, or ask Claude below.</p>
          ) : (
            <>
              <ol aria-label="Agenda items" className="divide-y divide-border-subtle">
                {items.data.map((item, i) => (
                  <li key={item.id}>
                    <AgendaItemRow
                      item={item}
                      number={i + 1}
                      above={items.data[i - 1]?.position}
                      below={items.data[i + 1]?.position}
                      meeting={meeting}
                      comments={byItem.get(item.id) ?? []}
                    />
                  </li>
                ))}
              </ol>
              {conversations.isError && (
                <p role="alert" className="text-sm text-body">
                  Couldn’t load the comments on the items.{' '}
                  <Button variant="link" onClick={() => void conversations.refetch()}>
                    Try again
                  </Button>
                </p>
              )}
              <p className="text-xs text-muted">
                💬 on an item to comment on it, or to ask for a change to just that item.
              </p>
              <p className="font-mono text-2xs text-muted">
                {timeBudget(
                  items.data.map((item) => item.minutes),
                  meeting,
                )}
              </p>
            </>
          )}
          {onAgenda.length > 0 && (
            <section aria-label="Comments on the agenda" className="flex flex-col gap-1">
              <p className="text-xs text-muted">On the agenda as a whole:</p>
              <CommentLinks meeting={meeting} conversations={onAgenda} />
            </section>
          )}
          <ItemForm agendaId={agenda.id} />
        </>
      )}
      {/* While Claude works on the meeting, asking again waits, as today. */}
      {meeting.activeRunId === null && <ImproveAgenda meetingId={meeting.id} />}
    </div>
  );
}

function Goal({ agenda }: { agenda: Agenda }) {
  const [editing, setEditing] = useState(false);
  const [goal, setGoal] = useState(agenda.goal ?? '');
  const { goal: save } = useAgendaChanges();
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    save.mutate(
      { path: { agendaId: agenda.id }, body: { goal: goal.trim() || null } },
      {
        onSuccess: () => {
          setEditing(false);
        },
      },
    );
  };
  if (editing) {
    return (
      <form noValidate onSubmit={submit} className="flex items-center gap-2">
        <Input
          size="sm"
          aria-label="Goal"
          className="flex-1"
          value={goal}
          placeholder="What the meeting is for"
          onChange={(event) => {
            setGoal(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setEditing(false);
          }}
        />
        <Button size="sm" type="submit" disabled={save.isPending}>
          Save
        </Button>
      </form>
    );
  }
  return (
    <p className="flex items-baseline gap-2 text-sm text-body">
      <span className="font-mono text-2xs tracking-caps text-muted uppercase">Goal</span>
      <span className={agenda.goal ? 'text-strong' : 'text-muted'}>
        {agenda.goal ?? 'None yet'}
      </span>
      <Button
        variant="link"
        onClick={() => {
          setGoal(agenda.goal ?? '');
          setEditing(true);
        }}
      >
        Change
      </Button>
    </p>
  );
}

// Today's quick asks: the label, and what Claude is told.
const IMPROVEMENTS = [
  [
    'Fit it to the time',
    'Make it fit the meeting length with realistic time boxes; cut or move what does not fit to a parking lot.',
  ],
  [
    'Sharper outcomes',
    'Make each item end in a clear outcome: a decision, an owner, or a next step.',
  ],
  ['Add owners', 'Give every item an owner from the attendees, based on who knows the topic.'],
  [
    'Carry over open items',
    'Add any open action items and unresolved questions from earlier meetings in the series and related TODOs.',
  ],
  ['Shorter', 'Make it shorter and easier to scan, without losing items.'],
] as const;

/** Today's **Improve**: an `agenda` run with what to change. */
function ImproveAgenda({ meetingId }: { meetingId: number }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const [tried, setTried] = useState(false);
  const run = useMeetingRun();
  const improve = (instructions: string) => {
    stopDictation();
    run.mutate(
      { path: { meetingId }, body: { kind: 'agenda', instructions } },
      {
        onSuccess: () => {
          setText('');
          setTried(false);
        },
      },
    );
  };
  const empty = tried && !text.trim();
  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
      <form
        noValidate
        className="flex items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (text.trim()) improve(text.trim());
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Input
            ref={box}
            aria-label="How to improve the agenda"
            value={text}
            invalid={empty}
            placeholder="Tell Claude how to improve the agenda… e.g. fit it in 25 minutes, pricing first"
            onChange={(event) => {
              setText(event.target.value);
              setTried(false);
            }}
          />
          {empty && <p className="text-xs text-danger-600">Say what to change</p>}
        </div>
        <Dictate target={box} onChange={setText} />
        <Button type="submit" disabled={run.isPending}>
          Improve
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {IMPROVEMENTS.map(([label, instructions]) => (
          <Button
            key={label}
            size="sm"
            variant="ghost"
            disabled={run.isPending}
            onClick={() => {
              improve(instructions);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
