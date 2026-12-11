// Bringing the database up to date when the server starts.
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Sqlite from 'better-sqlite3';
import { expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { databaseFile, migrateDatabase, openDatabase } from '../src/db/database.ts';

const NOW = new Date('2026-12-11T09:30:00.123Z');

function newFolder() {
  const folder = mkdtempSync(path.join(tmpdir(), 'duet-db-'));
  return { folder, config: loadConfig({ DUET_DATA: folder }) };
}

function query(file: string, sql: string) {
  const db = new Sqlite(file, { readonly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

function run(file: string, ...statements: string[]) {
  const db = new Sqlite(file);
  try {
    for (const sql of statements) db.exec(sql);
  } finally {
    db.close();
  }
}

test('makes the database in an empty data folder, with nothing to back up', async () => {
  const { folder, config } = newFolder();
  expect(migrateDatabase(config, NOW)).toEqual({ backup: null });
  expect(existsSync(path.join(folder, 'backups'))).toBe(false);

  const db = openDatabase(config);
  expect(await db.task.count()).toBe(0);
  await db.$disconnect();
});

test('does nothing when the database is up to date', () => {
  const { folder, config } = newFolder();
  migrateDatabase(config, NOW);
  expect(migrateDatabase(config, NOW)).toEqual({ backup: null });
  expect(existsSync(path.join(folder, 'backups'))).toBe(false);
});

test('backs up the database before applying a migration', () => {
  const { folder, config } = newFolder();
  // A database from before init, with something in it: as if init were a new migration.
  const file = databaseFile(folder);
  migrateDatabase(config, NOW);
  const tables = query(
    file,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%' AND name != '_prisma_migrations'",
  ) as { name: string }[];
  run(
    file,
    'PRAGMA foreign_keys = OFF',
    ...tables.map(({ name }) => `DROP TABLE "${name}"`),
    "UPDATE _prisma_migrations SET migration_name = '20260101000000_earlier'",
    'CREATE TABLE notes (text TEXT)',
    "INSERT INTO notes VALUES ('Order the banners')",
  );

  const { backup } = migrateDatabase(config, NOW);
  expect(backup).toBe(
    path.join(folder, 'backups', 'duet-2026-12-11T09-30-00Z-before-20261211214607_init.db'),
  );
  expect(query(String(backup), 'SELECT text FROM notes')).toEqual([{ text: 'Order the banners' }]);
  expect(query(String(backup), "SELECT name FROM sqlite_master WHERE name = 'Task'")).toEqual([]);
  expect(query(file, "SELECT name FROM sqlite_master WHERE name = 'Task'")).toHaveLength(1);
});

test('refuses to go on when a migration fails, and keeps the backup', () => {
  const { folder, config } = newFolder();
  migrateDatabase(config, NOW);
  const file = databaseFile(folder);
  // Forgetting that init ran makes deploy run it again, which fails: its tables are already there.
  run(
    file,
    "INSERT INTO Settings (id, aboutMe) VALUES (1, 'I plan the spring offsite.')",
    'DELETE FROM _prisma_migrations',
  );

  expect(() => migrateDatabase(config, NOW)).toThrow(/Couldn't update the database\. .*backups/);
  const backups = readdirSync(path.join(folder, 'backups'));
  expect(backups).toHaveLength(1);
  expect(
    query(path.join(folder, 'backups', backups[0] ?? ''), 'SELECT aboutMe FROM Settings'),
  ).toEqual([{ aboutMe: 'I plan the spring offsite.' }]);
});
