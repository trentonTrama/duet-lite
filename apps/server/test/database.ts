// A new, migrated database in a temporary folder, for tests that build the server.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.ts';
import { migrateDatabase, openDatabase } from '../src/db/database.ts';

export function testDatabase(env: Record<string, string> = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'duet-server-'));
  const config = loadConfig({ DUET_DATA: folder, ...env });
  migrateDatabase(config);
  return { folder, config, db: openDatabase(config) };
}
