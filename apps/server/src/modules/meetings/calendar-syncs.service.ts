// Calendar syncs: one at a time, read in the background while the app shows how it's going.
import type { CalendarSync, CalendarSyncCreate, SyncStatus } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { CalendarReader } from './calendar.ts';
import * as repo from './meetings.repository.ts';
import { applyReading } from './sync.ts';

/** The spec's limit: "At most two months." */
const MAX_RANGE_MS = 62 * 24 * 60 * 60 * 1000;
/** A sync left running by a duet-lite that quit. */
const CLOSED_WHILE_RUNNING = 'duet-lite closed while it ran.';

const syncChanged = (change: 'created' | 'updated', id: number) =>
  changed({ change, resource: 'calendar-sync', id });

function toSync(row: repo.CalendarSyncRow): CalendarSync {
  return {
    id: row.id,
    runId: row.runId,
    from: row.from.toISOString(),
    to: row.to.toISOString(),
    status: row.status as SyncStatus,
    activity: row.activity,
    summary: row.summary,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

export class CalendarSyncs {
  /** The sync this server is running, if any: only one at a time. */
  #active: { id: number | null; controller: AbortController } | null = null;
  private readonly db: Database;
  private readonly events: Events;
  private readonly reader: CalendarReader;

  constructor(db: Database, events: Events, reader: CalendarReader) {
    this.db = db;
    this.events = events;
    this.reader = reader;
  }

  async list(): Promise<CalendarSync[]> {
    return (await repo.listSyncs(this.db)).map(toSync);
  }

  async get(id: number): Promise<CalendarSync> {
    return toSync(await this.mustFind(id));
  }

  /** Starts reading, and answers at once with the sync still running. */
  async start(input: CalendarSyncCreate): Promise<CalendarSync> {
    const from = new Date(input.from);
    const to = new Date(input.to);
    if (!(from < to)) throw new ApiError(400, 'bad_request', '`from` must be before `to`.');
    if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
      throw new ApiError(400, 'bad_request', 'Sync at most two months at a time.');
    }
    // Claimed before anything is awaited, so two requests at once can't both start one.
    if (this.#active) throw new ApiError(409, 'conflict', 'A calendar sync is already running.');
    const active = { id: null as number | null, controller: new AbortController() };
    this.#active = active;
    try {
      await this.endLeftOver();
      const row = await this.events.afterSave(
        () => repo.createSync(this.db, { from, to, activity: 'Reading your calendar…' }),
        (saved) => [syncChanged('created', saved.id)],
      );
      active.id = row.id;
      void this.run(row.id, { from, to }, active.controller.signal);
      return toSync(row);
    } catch (error) {
      this.#active = null;
      throw error;
    }
  }

  /** Stops it. What it had read but not saved is dropped. */
  async stop(id: number): Promise<CalendarSync> {
    const row = await this.mustFind(id);
    if (row.status !== 'running') {
      throw new ApiError(409, 'conflict', 'That calendar sync has already ended.');
    }
    if (this.#active?.id === id) {
      this.#active.controller.abort();
      this.#active = null;
    }
    const ended = await this.end(id, { status: 'stopped' });
    return toSync(ended ?? (await this.mustFind(id)));
  }

  private async run(id: number, range: { from: Date; to: Date }, signal: AbortSignal) {
    const outcome = await this.readAndSave(id, range, signal);
    // Free for the next sync before this one shows as ended: an app that sees it end may start another at once.
    if (this.#active?.id === id) this.#active = null;
    if (!outcome) return;
    await this.end(id, outcome).catch((failed: unknown) => {
      process.stderr.write(`Couldn't record how calendar sync ${id} ended: ${String(failed)}\n`);
    });
  }

  /** How a sync ended, or null if it was stopped. */
  private async readAndSave(
    id: number,
    range: { from: Date; to: Date },
    signal: AbortSignal,
  ): Promise<{ status: SyncStatus; summary?: string; error: string | null } | null> {
    try {
      const reading = await this.reader.read(range, signal, (runId) => this.linkRun(id, runId));
      if (signal.aborted) return null;
      // One transaction, whose events go out once it's saved: a sync that fails halfway changes nothing.
      const result = await this.events.afterSave(
        () =>
          this.db.$transaction(
            async (tx) => {
              const applied = await applyReading(tx, reading, range);
              // Stopped while saving: rolled back, so a stopped sync saves nothing.
              if (signal.aborted) throw new Error('Stopped.');
              return applied;
            },
            { timeout: 60_000 },
          ),
        (saved) => saved.changes,
      );
      const unread = reading.events === null;
      return {
        status: unread ? 'failed' : 'done',
        summary: result.summary,
        error: unread ? 'Couldn’t read the calendar.' : null,
      };
    } catch (error) {
      if (signal.aborted) return null;
      return { status: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** So the app can show the run's log and cost beside the sync. */
  private async linkRun(id: number, runId: number): Promise<void> {
    await this.events.afterSave(
      () => repo.setSyncRun(this.db, id, runId),
      () => [syncChanged('updated', id)],
    );
  }

  /** Ends a sync that's still running. Null if something else ended it first, such as the user stopping it. */
  private end(
    id: number,
    outcome: { status: SyncStatus; summary?: string; error?: string | null },
  ) {
    return this.events.afterSave(
      () => repo.endSync(this.db, id, { ...outcome, finishedAt: new Date() }),
      (ended) => (ended ? [syncChanged('updated', id)] : []),
    );
  }

  /** A sync still "running" from before duet-lite last quit never will finish. */
  private async endLeftOver(): Promise<void> {
    for (const row of await repo.runningSyncs(this.db)) {
      await this.end(row.id, { status: 'failed', error: CLOSED_WHILE_RUNNING });
    }
  }

  private async mustFind(id: number): Promise<repo.CalendarSyncRow> {
    const row = await repo.findSync(this.db, id);
    if (!row) throw new ApiError(404, 'not_found', 'That calendar sync no longer exists.');
    return row;
  }
}
