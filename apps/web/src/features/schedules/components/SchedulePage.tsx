import { getScheduleOptions } from '@duet-lite/contract/react-query';
import type { Schedule } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Play } from 'lucide-react';
import { Button, LoadError, Loading, useToast } from '../../../components/ui/index.ts';
import { apiErrorMessage, isNotFound, retryUnlessNotFound } from '../../../lib/apiError.ts';
import { formatAgo, formatUntil, formatWhen } from '../../../lib/format.ts';
import { useRunSchedule } from '../hooks/useRunSchedule.ts';
import { RunHistory } from './RunHistory.tsx';
import { ScheduleForm } from './ScheduleForm.tsx';

const frame = 'mx-auto max-w-4xl px-8 py-6';

/** `#/s/2`: a schedule, when it runs, Run now, its settings and its run history, as today. */
export function SchedulePage() {
  const { scheduleId = '' } = useParams({ strict: false });
  const id = Number(scheduleId);
  const schedule = useQuery({
    ...getScheduleOptions({ path: { scheduleId: id } }),
    enabled: id > 0,
    retry: retryUnlessNotFound,
  });
  if (!(id > 0) || (schedule.isError && isNotFound(schedule.error)))
    return (
      <div className={frame}>
        <h1 className="text-2xl">Schedule not found</h1>
        <p className="mt-2 text-sm text-body">
          It may have been deleted.{' '}
          <Link to="/s" className="text-link underline decoration-accent-300 underline-offset-2">
            See all schedules
          </Link>
        </p>
      </div>
    );
  if (schedule.isPending)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Schedule</h1>
        <Loading>Loading the schedule…</Loading>
      </div>
    );
  if (schedule.isError)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Schedule</h1>
        <LoadError
          error={schedule.error}
          what="Couldn’t load the schedule."
          onRetry={() => void schedule.refetch()}
        />
      </div>
    );
  return <ScheduleView schedule={schedule.data} />;
}

function ScheduleView({ schedule }: { schedule: Schedule }) {
  const run = useRunSchedule();
  const toast = useToast();
  const runNow = () => {
    run.mutate(
      { path: { scheduleId: schedule.id } },
      {
        onSuccess: (started) => {
          toast(
            started.taskId === null ? 'Started a run' : `Started a run → TODO #${started.taskId}`,
          );
        },
        onError: (error) => {
          toast(apiErrorMessage(error, 'Couldn’t start a run.'));
        },
      },
    );
  };
  return (
    <div className={frame}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 flex-1 text-2xl">{schedule.title}</h1>
        <Button onClick={runNow} disabled={run.isPending}>
          <Play aria-hidden /> Run now
        </Button>
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        <span>{schedule.cronDescription}</span>
        <span>
          {!schedule.isEnabled ? (
            <strong className="text-strong">Paused</strong>
          ) : schedule.nextRunAt ? (
            <>
              Next run <strong className="text-strong">{formatWhen(schedule.nextRunAt)}</strong> (
              {formatUntil(schedule.nextRunAt)})
            </>
          ) : (
            'No upcoming run'
          )}
        </span>
        <span>
          {schedule.lastRunAt ? `Last run ${formatAgo(schedule.lastRunAt)}` : 'Never run'}
        </span>
      </p>
      {schedule.cronError && (
        <p role="alert" className="mt-3 rounded-md bg-danger-100 px-3 py-2 text-sm text-danger-600">
          Can’t run: {schedule.cronError}
        </p>
      )}
      <div className="mt-6">
        <ScheduleForm schedule={schedule} />
      </div>
      <RunHistory scheduleId={schedule.id} />
    </div>
  );
}
