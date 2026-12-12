// `npm run db:seed`: fills an empty development database (DUET_DATA, or .dev-data/) with the spec's examples.
import { mkdirSync } from 'node:fs';
import { loadConfig } from '../src/config.ts';
import { databaseFile, migrateDatabase, openDatabase } from '../src/db/database.ts';
import { seedDatabase } from './seed-data.ts';

// The packaged app runs with NODE_ENV=production. Its database is the user's, never a place for examples.
if (process.env.NODE_ENV === 'production') {
  process.stderr.write('Not seeding: NODE_ENV is production. The seed is for development only.\n');
  process.exit(1);
}
// loadConfig refuses the old app's data folder.
const config = loadConfig();
mkdirSync(config.dataFolder, { recursive: true });
migrateDatabase(config);
const db = openDatabase(config);
try {
  await seedDatabase(db);
  process.stdout.write(`Added the spec's examples to ${databaseFile(config.dataFolder)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
