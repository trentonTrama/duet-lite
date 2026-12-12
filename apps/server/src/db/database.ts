// The database: brought up to date when the server starts, then opened.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import Sqlite from 'better-sqlite3';
import type { Config } from '../config.ts';
import { PrismaClient } from '../generated/prisma/client.ts';

export type Database = PrismaClient;

const SERVER = path.resolve(import.meta.dirname, '../..');
const MIGRATIONS = path.join(SERVER, 'prisma/migrations');
const PRISMA_CLI = createRequire(import.meta.url).resolve('prisma/build/index.js');

export const databaseFile = (dataFolder: string) => path.join(dataFolder, 'duet.db');

/**
 * Applies the migrations the database doesn't have yet, after backing it up. Throws if one fails, so the server
 * doesn't start on a database it can't use. Never `db push` or `migrate reset`: they can drop the user's data.
 */
export function migrateDatabase(config: Config, now = new Date()): { backup: string | null } {
  const file = databaseFile(config.dataFolder);
  const [next] = pendingMigrations(file);
  if (!next) return { backup: null };

  const backup = existsSync(file) ? backUp(file, config.dataFolder, now, next) : null;
  const result = spawnSync(process.execPath, [PRISMA_CLI, 'migrate', 'deploy'], {
    cwd: SERVER,
    encoding: 'utf8',
    // prisma.config.ts reads the same config from another folder, so it gets the folders already resolved: the
    // database from DUET_DATA even when it was a default, and DUET_WEB, which it checks, even when it was relative.
    // CHECKPOINT_DISABLE: the Prisma CLI otherwise reports to Prisma's servers.
    // ELECTRON_RUN_AS_NODE: in the packaged app process.execPath is Electron, which without it would open another
    // copy of the app instead of running the CLI. Plain Node ignores it.
    env: {
      ...process.env,
      DUET_DATA: config.dataFolder,
      DUET_WEB: config.webFolder ?? '',
      CHECKPOINT_DISABLE: '1',
      ELECTRON_RUN_AS_NODE: '1',
    },
  });
  if (result.status !== 0) {
    const kept = backup ? ` The database from before is in ${backup}.` : '';
    throw new Error(
      `Couldn't update the database.${kept}\n${result.stdout}${result.stderr}${result.error?.message ?? ''}`,
    );
  }
  return { backup };
}

/** Opens the database. Call migrateDatabase first. */
export function openDatabase(config: Config): Database {
  const adapter = new PrismaBetterSqlite3({ url: `file:${databaseFile(config.dataFolder)}` });
  return new PrismaClient({ adapter });
}

/** The committed migrations the database hasn't applied, oldest first. */
function pendingMigrations(file: string): string[] {
  const all = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (!existsSync(file)) return all;
  const db = new Sqlite(file, { readonly: true, fileMustExist: true });
  try {
    const hasTable = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'")
      .get();
    // A migration that failed has no finished_at. It still counts as pending, so deploy runs and reports it.
    const applied = hasTable
      ? new Set(
          db
            .prepare(
              'SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
            )
            .all()
            .map((row) => (row as { name: string }).name),
        )
      : new Set<string>();
    return all.filter((name) => !applied.has(name));
  } finally {
    db.close();
  }
}

/**
 * Copies the database to backups/, named for when and for the first migration it's about to get. VACUUM INTO
 * makes a consistent copy, including anything still in the write-ahead log, which copying the file would miss.
 */
function backUp(file: string, dataFolder: string, now: Date, nextMigration: string): string {
  const folder = path.join(dataFolder, 'backups');
  mkdirSync(folder, { recursive: true });
  const stamp = now
    .toISOString()
    .replaceAll(':', '-')
    .replace(/\.\d+Z$/, 'Z');
  const backup = path.join(folder, `duet-${stamp}-before-${nextMigration}.db`);
  const db = new Sqlite(file, { readonly: true, fileMustExist: true });
  try {
    db.prepare('VACUUM INTO ?').run(backup);
  } finally {
    db.close();
  }
  return backup;
}
