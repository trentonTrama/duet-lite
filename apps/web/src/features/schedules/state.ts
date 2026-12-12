import type { Schedule } from '@duet-lite/contract/types';
import type { ScheduleState } from '@duet-lite/design-system';

/** Whether a schedule runs: one that can't (a bad cron) says so first, then one that's off. */
export const scheduleState = (schedule: Schedule): ScheduleState =>
  schedule.cronError ? 'broken' : schedule.isEnabled ? 'on' : 'paused';
