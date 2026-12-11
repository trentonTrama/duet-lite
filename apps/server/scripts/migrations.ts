// Every change to the database goes through a Prisma migration, so the user's database can always be brought up to
// date from what's in the repo, and nobody's database ends up in a shape no migration describes. See CLAUDE.md.
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SERVER = 'apps/server';
/** The schema is a folder, one file per area. */
export const SCHEMA = `${SERVER}/prisma/schema/`;
export const MIGRATIONS = `${SERVER}/prisma/migrations/`;

export interface Change {
  status: 'added' | 'changed' | 'deleted';
  path: string;
}

/** Reads `git diff --name-status -M` output. A rename counts as deleting the old path and adding the new one. */
export function parseNameStatus(output: string): Change[] {
  return output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line): Change[] => {
      const [code = '', ...paths] = line.split('\t');
      const [from = '', to = ''] = paths;
      if (code.startsWith('R')) {
        return [
          { status: 'deleted', path: from },
          { status: 'added', path: to },
        ];
      }
      if (code.startsWith('A') || code.startsWith('C'))
        return [{ status: 'added', path: to || from }];
      if (code.startsWith('D')) return [{ status: 'deleted', path: from }];
      return [{ status: 'changed', path: from }];
    });
}

/**
 * What's wrong with a set of changes, compared with main. Empty if nothing is. `databaseChanged` says whether the
 * schema's changes reach the database: a change to the generator or a comment needs no migration.
 */
export function migrationProblems(
  changes: Change[],
  databaseChanged: () => boolean = () => true,
): string[] {
  const problems: string[] = [];
  for (const { status, path } of changes) {
    // A migration on main may already have run on someone's database, so changing it would leave theirs different.
    if (path.startsWith(MIGRATIONS) && status !== 'added') {
      problems.push(
        `${path} is already on main. Never change or delete a migration: add a new one that fixes it.`,
      );
    }
  }
  // Deleting a schema file changes the schema too: its models are gone, or moved to another file.
  const schemaChanged = changes.some(
    (c) => c.path.startsWith(SCHEMA) && c.path.endsWith('.prisma'),
  );
  const migrationAdded = changes.some(
    (c) =>
      c.status === 'added' && c.path.startsWith(MIGRATIONS) && c.path.endsWith('/migration.sql'),
  );
  if (schemaChanged && !migrationAdded && databaseChanged()) {
    problems.push(`${SCHEMA} changed without a new migration. ${HOW_TO_MIGRATE}`);
  }
  return problems;
}

const HOW_TO_MIGRATE =
  'In apps/server, run `npx prisma migrate dev --name <what-changed>` and commit what it makes.';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });

/** Everything that differs from where this branch left `base`, including changes not committed yet. */
export function changesSince(base: string): Change[] {
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const tracked = parseNameStatus(
    git('diff', '--name-status', '-M', mergeBase, '--', `${SERVER}/prisma`),
  );
  const untracked = git('ls-files', '--others', '--exclude-standard', '--', `${SERVER}/prisma`)
    .split('\n')
    .filter(Boolean)
    .map((path): Change => ({ status: 'added', path }));
  return [...tracked, ...untracked];
}

export const hasRef = (ref: string) =>
  spawnSync('git', ['rev-parse', '--verify', '--quiet', ref]).status === 0;

/** Checks that replaying every migration gives exactly the schema. Returns a problem, or null if they match. */
export function schemaDrift(root: string): string | null {
  const schema = join(root, SCHEMA);
  const files = existsSync(schema)
    ? readdirSync(schema).filter((name) => name.endsWith('.prisma'))
    : [];
  if (files.length === 0) return null;
  if (!existsSync(join(root, MIGRATIONS, 'migration_lock.toml'))) {
    return `${SCHEMA} exists, but there are no migrations yet. ${HOW_TO_MIGRATE}`;
  }
  const prisma = join(root, 'node_modules/.bin/prisma');
  if (!existsSync(prisma)) return `${SCHEMA} exists, but Prisma isn't installed. Run \`npm ci\`.`;

  return withDiff(root, schema, (diff) => {
    // Make sure the comparison can see a difference at all, so a broken setup can't pass.
    if (
      files.some((name) => /^\s*model\s/m.test(readFileSync(join(schema, name), 'utf8'))) &&
      diff(['--from-empty'], ['--to-schema', schema]).status !== 2
    ) {
      return `Prisma couldn't compare ${SCHEMA} with anything, so the migrations can't be checked.`;
    }
    const result = diff(['--from-migrations', join(root, MIGRATIONS)], ['--to-schema', schema]);
    if (result.status === 0) return null;
    const output = result.stdout.replace(/^Loaded Prisma config.*$/m, '').trim();
    if (result.status === 2)
      return `The migrations don't build ${SCHEMA}:\n${output}\n${HOW_TO_MIGRATE}`;
    return `Couldn't compare the migrations with ${SCHEMA}:\n${result.stderr.trim() || output}`;
  });
}

type Diff = (from: string[], to: string[]) => SpawnSyncReturns<string>;

/**
 * Runs `fn` with a way to call `prisma migrate diff`. Prisma 7 needs a database URL to replay migrations, and
 * without one it silently reports no difference. So the check brings its own config and throwaway database,
 * instead of trusting whatever the server's config says.
 */
function withDiff<T>(root: string, schema: string, fn: (diff: Diff) => T): T {
  const prisma = join(root, 'node_modules/.bin/prisma');
  const temp = mkdtempSync(join(tmpdir(), 'duet-migrations-'));
  try {
    const config = join(temp, 'prisma.config.mjs');
    const settings = { schema, datasource: { url: `file:${join(temp, 'check.db')}` } };
    writeFileSync(config, `export default ${JSON.stringify(settings)};\n`);
    return fn((from, to) =>
      spawnSync(prisma, ['migrate', 'diff', '--config', config, ...from, ...to, '--exit-code'], {
        cwd: join(root, SERVER),
        encoding: 'utf8',
        env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1', CHECKPOINT_DISABLE: '1' },
      }),
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * Whether two schema folders would give different databases. When unsure, says they would, so the check asks
 * for a migration rather than letting a change through.
 */
export function databaseDiffers(root: string, from: string, to: string): boolean {
  return withDiff(root, to, (diff) => {
    // A comparison that can't see a difference at all must not pass, as in schemaDrift.
    if (diff(['--from-empty'], ['--to-schema', to]).status !== 2) return true;
    return diff(['--from-schema', from], ['--to-schema', to]).status !== 0;
  });
}

/** Whether this branch's schema changes the database, compared with where it left `base`. */
export function databaseChangedSince(base: string, root: string): boolean {
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const files = git('ls-tree', '--name-only', mergeBase, '--', SCHEMA)
    .split('\n')
    .filter((file) => file.endsWith('.prisma'));
  // No schema on main yet: everything in it is new.
  if (files.length === 0) return true;
  const temp = mkdtempSync(join(tmpdir(), 'duet-main-schema-'));
  try {
    for (const file of files) {
      writeFileSync(join(temp, file.slice(SCHEMA.length)), git('show', `${mergeBase}:${file}`));
    }
    return databaseDiffers(root, temp, join(root, SCHEMA));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
