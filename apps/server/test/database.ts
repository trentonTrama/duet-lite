// A new, empty database for tests that build the server: SQLite, migrated, in a temporary folder. Or, when
// DUET_TEST_POSTGRES is a Postgres URL, a new schema there (`npm run test:postgres`, and CI).
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { afterAll } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { migrateDatabase, openDatabase, type Database } from '../src/db/database.ts';
import { PrismaClient } from '../src/generated/prisma/client.ts';

const POSTGRES_URL = process.env.DUET_TEST_POSTGRES;
// `npm run test:postgres` sets this, so a missing URL fails instead of quietly testing SQLite again.
if (process.env.DUET_TEST_DATABASE === 'postgres' && !POSTGRES_URL) {
  throw new Error('Set DUET_TEST_POSTGRES to a Postgres URL, such as the CI job in ci.yml does.');
}

// What each test file made on Postgres, taken away when it ends: a local Postgres outlives the run.
const made: { schema: string; db: Database }[] = [];
afterAll(async () => {
  if (!POSTGRES_URL || made.length === 0) return;
  await Promise.all(made.map(({ db }) => db.$disconnect()));
  const client = new pg.Client({ connectionString: POSTGRES_URL });
  await client.connect();
  try {
    for (const { schema } of made) await client.query(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await client.end();
  }
});

/**
 * After inserting rows with explicit ids, such as the seed: makes the next id on Postgres follow the largest one.
 * Postgres's sequences don't move for an id that's given, so the next insert would reuse 1. SQLite needs nothing.
 */
export async function afterExplicitIds(db: Database): Promise<void> {
  const schema = made.find((entry) => entry.db === db)?.schema;
  if (!POSTGRES_URL || schema === undefined) return;
  const client = new pg.Client({ connectionString: POSTGRES_URL });
  await client.connect();
  try {
    await client.query(`SET search_path TO "${schema}"`);
    const { rows } = await client.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = $1 AND column_default LIKE 'nextval%'`,
      [schema],
    );
    for (const { table_name: table, column_name: column } of rows) {
      const name = `"${schema}"."${table}"`;
      await client.query(
        `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX("${column}") FROM ${name}), 0) + 1, false)`,
        [name, column],
      );
    }
  } finally {
    await client.end();
  }
}

/** The old app's stand-in for `claude`: a short, successful run. Never a real, billed one. */
export const FAKE_CLAUDE = path.resolve(
  import.meta.dirname,
  '../../../test/fixtures/fake-claude.mjs',
);

export async function testDatabase(env: Record<string, string> = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'duet-server-'));
  // Adding a task or a message starts Claude, so every test server has the fake one, unless a test says otherwise.
  // PATH, so its `#!/usr/bin/env node` finds Node, as the real one would on the user's computer.
  const config = loadConfig({
    DUET_DATA: folder,
    DUET_CLAUDE_BIN: FAKE_CLAUDE,
    PATH: process.env.PATH ?? '',
    ...env,
  });
  if (POSTGRES_URL) return { folder, config, db: await postgresDatabase(POSTGRES_URL) };
  migrateDatabase(config);
  return { folder, config, db: openDatabase(config) };
}

// The migrations are SQLite's, so Postgres gets its tables straight from the schema (#13). The schema's provider
// must already say postgresql: the CI job swaps it, since Prisma can't choose the database at run time.
let script: string | undefined;

function schemaScript(): string {
  if (script !== undefined) return script;
  const server = path.resolve(import.meta.dirname, '..');
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const args = ['migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema', '--script'];
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: server,
    encoding: 'utf8',
    env: { ...process.env, CHECKPOINT_DISABLE: '1' },
  });
  if (result.status !== 0 || !result.stdout.includes('CREATE TABLE')) {
    throw new Error(`Couldn't make the Postgres tables from the schema.\n${result.stderr}`);
  }
  // SERIAL is Postgres's: without it, the schema still says sqlite.
  if (!result.stdout.includes('SERIAL')) {
    throw new Error(
      'The schema still says provider = "sqlite". Swap it to "postgresql" and run `npm run postinstall -w apps/server` first, as the postgres job in ci.yml does.',
    );
  }
  script = result.stdout;
  return script;
}

/** A schema of its own, so test files running side by side don't see each other's rows. */
async function postgresDatabase(url: string): Promise<Database> {
  const tables = schemaScript();
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";`);
    await client.query(tables);
  } finally {
    await client.end();
  }
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema }) });
  made.push({ schema, db });
  return db;
}
