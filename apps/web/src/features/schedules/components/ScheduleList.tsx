import { listSchedulesOptions } from '@duet-lite/contract/react-query';
import type { Schedule } from '@duet-lite/contract/types';
import { scheduleStateLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { Badge, buttonVariants, LoadError, Loading } from '../../../components/ui/index.ts';
import { formatUntil } from '../../../lib/format.ts';
import { scheduleState } from '../state.ts';

/** The sidebar's list on Scheduled, as today's: each with when it runs and when it runs next. */
export function ScheduleList() {
  const schedules = useQuery(listSchedulesOptions());
  const { scheduleId } = useParams({ strict: false });
  return (
    <div className="flex flex-col gap-1 p-2">
      <Link to="/s/new" className={buttonVariants({ size: 'sm', className: 'mb-1 self-start' })}>
        <Plus aria-hidden /> New schedule
      </Link>
      {schedules.isPending ? (
        <Loading className="px-2">Loading schedules…</Loading>
      ) : schedules.isError ? (
        <LoadError
          className="px-2"
          error={schedules.error}
          what="Couldn’t load the schedules."
          onRetry={() => void schedules.refetch()}
        />
      ) : schedules.data.length === 0 ? (
        <p className="px-2 py-4 text-sm text-muted">
          No schedules yet.
          <br />
          Schedules run a prompt for you automatically.
        </p>
      ) : (
        <ul aria-label="Schedules" className="flex flex-col gap-0.5">
          {schedules.data.map((schedule) => (
            <li key={schedule.id}>
              <ScheduleItem schedule={schedule} isCurrent={String(schedule.id) === scheduleId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScheduleItem({ schedule, isCurrent }: { schedule: Schedule; isCurrent: boolean }) {
  const state = scheduleState(schedule);
  const look = scheduleStateLook[state];
  return (
    <Link
      to="/s/$scheduleId"
      params={{ scheduleId: String(schedule.id) }}
      aria-current={isCurrent ? 'page' : undefined}
      className="flex flex-col gap-1 rounded-md px-2 py-2 outline-none [transition:var(--transition-control)] hover:bg-paper-0 focus-visible:ring-3 focus-visible:ring-focus aria-[current=page]:bg-paper-0 aria-[current=page]:shadow-sm"
    >
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate text-sm text-strong">{schedule.title}</span>
        {state !== 'on' && (
          <Badge tone={look.tone} className="ml-auto shrink-0">
            {look.label}
          </Badge>
        )}
      </span>
      <span className="flex flex-wrap gap-x-2 text-xs text-muted">
        <span>{schedule.cronDescription}</span>
        {state === 'on' && schedule.nextRunAt && (
          <span className="font-mono text-2xs">next {formatUntil(schedule.nextRunAt)}</span>
        )}
      </span>
    </Link>
  );
}
