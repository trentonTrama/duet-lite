import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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
