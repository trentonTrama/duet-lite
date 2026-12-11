import { expect, test } from 'vitest';
import { MIGRATIONS, SCHEMA, migrationProblems, parseNameStatus } from '../scripts/migrations.ts';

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
