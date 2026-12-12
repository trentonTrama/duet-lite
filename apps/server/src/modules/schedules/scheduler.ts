// Starts each schedule's run when it's due. A time missed while duet-lite was closed gets one catch-up run when
// it opens, never one per missed time, as the old app did.
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import { readCron } from './cron.ts';
import { scheduleEvent } from './schedules.service.ts';

/** How often it looks. A run starts at most this late. */
const TICK_MS = 20_000;
/** Later than this, a run was missed rather than just late: it's a catch-up. */
const CATCH_UP_AFTER_MS = 2 * 60_000;

/** The run a schedule starts. The runner's kind of work for `schedule` makes its task, or posts to the conversation. */
export interface ScheduleRun {
  agentId: number;
  kind: 'schedule';
  scheduleId: number;
  conversationId: number | null;
  trigger: 'schedule' | 'catch-up';
}

/** How a schedule starts a run: the runner's queue (#38's `RunQueue`) fits, and tests use a fake. */
export interface RunStarter {
  add(run: ScheduleRun): Promise<{ id: number }>;
}

export interface SchedulerOptions {
  tickMs?: number;
  now?: () => Date;
  log?: (message: string) => void;
}

export class Scheduler {
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<void> | undefined;
  private readonly db: Database;
  private readonly events: Events;
  private readonly runs: RunStarter;
  private readonly tickMs: number;
  private readonly now: () => Date;
  private readonly log: (message: string) => void;

  constructor(
    db: Database,
    events: Events,
    runs: RunStarter,
    { tickMs = TICK_MS, now = () => new Date(), log = writeLog }: SchedulerOptions = {},
  ) {
    this.db = db;
    this.events = events;
    this.runs = runs;
    this.tickMs = tickMs;
    this.now = now;
    this.log = log;
  }

  /** Looks now, which is when a missed time catches up, then every tick. */
  start(): void {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.tickMs);
  }

  /** Stops looking, and waits for a look in progress. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.ticking;
  }

  /** One look. A look already in progress is waited for, not doubled. */
  tick(): Promise<void> {
    this.ticking ??= this.startDue().finally(() => {
      this.ticking = undefined;
    });
    return this.ticking;
  }

  private async startDue(): Promise<void> {
    const now = this.now();
    const schedules = await this.db.schedule.findMany({ where: { isEnabled: true } });
    for (const schedule of schedules) {
      try {
        await this.startIfDue(schedule.id, schedule.cron, schedule.nextRunAt, now);
      } catch (error) {
        this.log(`Schedule ${schedule.id} couldn't start: ${String(error)}`);
      }
    }
  }

  private async startIfDue(id: number, cron: string, due: Date | null, now: Date): Promise<void> {
    const { error, next } = readCron(cron, now);
    if (error) return;
    const nextRunAt = next[0] ?? null;
    if (due === null) {
      // Never planned, such as one brought in from the old app: plan it, without running.
      await this.events.afterSave(
        () => this.db.schedule.update({ where: { id }, data: { nextRunAt } }),
        (saved) => [scheduleEvent('updated', saved)],
      );
      return;
    }
    if (due > now) return;
    // Moved on before the run starts, and only if no one else did: a slow run or a second look can't start it
    // twice.
    const claimed = await this.events.afterSave(
      async () => {
        const { count } = await this.db.schedule.updateMany({
          where: { id, isEnabled: true, nextRunAt: due },
          data: { nextRunAt, lastRunAt: now },
        });
        return count > 0 ? await this.db.schedule.findUnique({ where: { id } }) : null;
      },
      (saved) => (saved ? [scheduleEvent('updated', saved)] : []),
    );
    if (!claimed) return;
    const agentId = await this.claude();
    if (agentId === null) {
      this.log(`Schedule ${id} is due, but there is no Claude agent to run it.`);
      return;
    }
    await this.runs.add({
      agentId,
      kind: 'schedule',
      scheduleId: id,
      conversationId: claimed.conversationId,
      trigger: now.getTime() - due.getTime() > CATCH_UP_AFTER_MS ? 'catch-up' : 'schedule',
    });
  }

  /** Schedules are Claude's to run: the built-in agent. */
  private async claude(): Promise<number | null> {
    const agent = await this.db.agent.findFirst({
      where: { isBuiltIn: true },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    return agent?.id ?? null;
  }
}

function writeLog(message: string): void {
  process.stderr.write(`${message}\n`);
}
