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
import { loadConfig } from '../src/config.ts';
import { migrateDatabase, openDatabase, type Database } from '../src/db/database.ts';
import { PrismaClient } from '../src/generated/prisma/client.ts';

const POSTGRES_URL = process.env.DUET_TEST_POSTGRES;

export async function testDatabase(env: Record<string, string> = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'duet-server-'));
  const config = loadConfig({ DUET_DATA: folder, ...env });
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
  script = result.stdout;
  return script;
}

/** A schema of its own, so test files running side by side don't see each other's rows. */
async function postgresDatabase(url: string): Promise<Database> {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";`);
    await client.query(schemaScript());
  } finally {
    await client.end();
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema }) });
}
