import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Sqlite from 'better-sqlite3';
import { expect, test } from 'vitest';
import {
  MIGRATIONS,
  SCHEMA,
  databaseDiffers,
  migrationProblems,
  parseNameStatus,
} from '../scripts/migrations.ts';

const migration = (name: string) => `${MIGRATIONS}${name}/migration.sql`;
const schemaFile = `${SCHEMA}tasks.prisma`;

test('reads added, changed, deleted and renamed files', () => {
  const output = [
    'A\tnew.sql',
    'M\tschema.prisma',
    'D\told.sql',
    'R087\tfrom.sql\tto.sql',
    '',
  ].join('\n');
  expect(parseNameStatus(output)).toEqual([
    { status: 'added', path: 'new.sql' },
    { status: 'changed', path: 'schema.prisma' },
    { status: 'deleted', path: 'old.sql' },
    { status: 'deleted', path: 'from.sql' },
    { status: 'added', path: 'to.sql' },
  ]);
});

test('a schema change comes with a new migration', () => {
  expect(migrationProblems([{ status: 'changed', path: schemaFile }])).toEqual([
    expect.stringContaining('without a new migration'),
  ]);
  expect(migrationProblems([{ status: 'added', path: schemaFile }])).toHaveLength(1);
  // Deleting a schema file removes or moves its models, which changes the schema too.
  expect(migrationProblems([{ status: 'deleted', path: schemaFile }])).toHaveLength(1);
  expect(
    migrationProblems([
      { status: 'changed', path: schemaFile },
      { status: 'added', path: migration('20261211000000_add_task_notes') },
    ]),
  ).toEqual([]);
});

test('a migration that is on main never changes', () => {
  for (const status of ['changed', 'deleted'] as const) {
    expect(migrationProblems([{ status, path: migration('20261201000000_init') }])).toEqual([
      expect.stringContaining('Never change or delete a migration'),
    ]);
  }
  // Renaming one is deleting it.
  const renamed = parseNameStatus(`R100\t${migration('a')}\t${migration('b')}`);
  expect(migrationProblems(renamed)).toHaveLength(1);
  expect(
    migrationProblems([{ status: 'changed', path: `${MIGRATIONS}migration_lock.toml` }]),
  ).toHaveLength(1);
});

test('changes that do not touch the database are fine', () => {
  expect(migrationProblems([{ status: 'changed', path: 'apps/server/src/main.ts' }])).toEqual([]);
  expect(migrationProblems([])).toEqual([]);
});

test("a schema change that doesn't reach the database needs no migration", () => {
  const changed = [{ status: 'changed', path: schemaFile }] as const;
  expect(migrationProblems([...changed], () => false)).toEqual([]);
  expect(migrationProblems([...changed], () => true)).toHaveLength(1);
});

test('Prisma tells a change to the database from one that only changes the generator', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const copy = () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'duet-schema-'));
    cpSync(path.join(root, SCHEMA), folder, { recursive: true });
    return folder;
  };
  const edit = (folder: string, file: string, change: (text: string) => string) => {
    writeFileSync(path.join(folder, file), change(readFileSync(path.join(folder, file), 'utf8')));
  };
  const main = copy();

  const generatorOnly = copy();
  edit(generatorOnly, 'main.prisma', (text) =>
    text.replace('importFileExtension    = "ts"', 'importFileExtension    = "js"'),
  );
  expect(databaseDiffers(root, main, generatorOnly)).toBe(false);

  const newColumn = copy();
  edit(newColumn, 'main.prisma', (text) =>
    text.replace('model BlockedTool {', 'model BlockedTool {\n  note String @default("")'),
  );
  expect(databaseDiffers(root, main, newColumn)).toBe(true);
}, 30_000); // Four runs of the Prisma CLI, which take over 5 seconds on CI.

const ROOT = path.resolve(import.meta.dirname, '../../..');
const sql = (name: string) => readFileSync(path.join(ROOT, migration(name)), 'utf8');
const names = readdirSync(path.join(ROOT, MIGRATIONS))
  .filter((name) => !name.endsWith('.toml'))
  .sort();

/** A database with the migrations before `name`, to add rows to before it runs. */
function migratedUpTo(name: string) {
  const db = new Sqlite(':memory:');
  for (const each of names.slice(0, names.indexOf(name))) db.exec(sql(each));
  // Only the runs matter here, not the agents they'd belong to.
  db.pragma('foreign_keys = OFF');
  return db;
}

test('the runs so far have used nothing counted, as a list that reads back', () => {
  const db = migratedUpTo('20261218010553_run_usage');
  db.prepare('INSERT INTO "Run" ("id", "agentId", "kind") VALUES (1, 1, ?)').run('plan');
  db.exec(sql('20261218010553_run_usage'));
  expect(db.prepare('SELECT "usage" FROM "Run"').get()).toEqual({ usage: '[]' });
});

test('runs saved before each run counted its own cost keep only their own', () => {
  const db = migratedUpTo('20261218020000_run_own_cost');
  const add = db.prepare(
    'INSERT INTO "Run" ("id", "agentId", "kind", "sessionId", "costUsd", "cliTotals") VALUES (?, 1, ?, ?, ?, ?)',
  );
  // One session whose CLI carried its figure on, one run in another session, and one stopped run between.
  add.run(1, 'plan', 'sess-a', 0.1, null);
  add.run(2, 'plan', 'sess-a', 0.25, null);
  add.run(3, 'plan', 'sess-b', 0.05, null);
  add.run(4, 'plan', 'sess-a', null, null);
  add.run(5, 'plan', 'sess-a', 0.4, null);
  // The CLI started over: less than the run before, so it's the run's own.
  add.run(6, 'plan', 'sess-a', 0.03, null);
  // Saved since: already its own.
  add.run(7, 'plan', 'sess-a', 0.5, '{}');
  db.exec(sql('20261218020000_run_own_cost'));
  const costs = db.prepare('SELECT "id", "costUsd" FROM "Run" ORDER BY "id"').all();
  expect(costs).toEqual([
    { id: 1, costUsd: 0.1 },
    { id: 2, costUsd: expect.closeTo(0.15, 9) as number },
    { id: 3, costUsd: 0.05 },
    { id: 4, costUsd: null },
    { id: 5, costUsd: expect.closeTo(0.15, 9) as number },
    { id: 6, costUsd: 0.03 },
    { id: 7, costUsd: 0.5 },
  ]);
});

test('the runs so far, and the quick calls, are kept apart from what they were for', () => {
  const db = migratedUpTo('20261218020709_spend_ledger');
  db.prepare('INSERT INTO "AiCall" ("kind", "costUsd") VALUES (?, ?)').run('task-title', 0.001);
  const add = db.prepare(
    `INSERT INTO "Run" ("id", "agentId", "kind", "taskId", "meetingId", "scheduleId", "costUsd", "startedAt", "usage")
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, '[]')`,
  );
  add.run(1, 'summary', null, 3, null, 0.5, 1765364400000);
  add.run(2, 'schedule', 12, null, 2, 0.05, 1765368000000);
  add.run(3, 'plan', 12, null, null, null, 1765371600000);
  add.run(4, 'plan', 12, null, null, 0.2, null);
  db.exec(sql('20261218020709_spend_ledger'));
  const kept = db.prepare('SELECT "kind", "area", "runId", "costUsd" FROM "AiCall" ORDER BY "id"');
  expect(kept.all()).toEqual([
    { kind: 'task-title', area: 'naming', runId: null, costUsd: 0.001 },
    { kind: 'summary', area: 'meetings', runId: 1, costUsd: 0.5 },
    { kind: 'schedule', area: 'schedules', runId: 2, costUsd: 0.05 },
  ]);
});
