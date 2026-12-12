// Starts the server: `npm run dev:server`.
import { mkdirSync } from 'node:fs';
import { loadConfig } from './config.ts';
import { migrateDatabase, openDatabase } from './db/database.ts';
import { buildServer } from './http/server.ts';
import { Events } from './http/events.ts';
import { Tokens } from './http/tokens.ts';
import { Runner } from './runner/runner.ts';

const config = loadConfig();
mkdirSync(config.dataFolder, { recursive: true });
// Before listening: if a migration fails this throws, and the server doesn't start on a database it can't use.
const { backup } = migrateDatabase(config);
if (backup) process.stdout.write(`Updated the database. The copy from before is in ${backup}\n`);
const tokens = new Tokens();
const db = openDatabase(config);
const events = new Events();
const runner = new Runner({ config, db, events, tokens });
const app = await buildServer(config, db, { logger: true, tokens, events, runner });
// This computer only: nothing else on the network may reach duet-lite.
await app.listen({ host: '127.0.0.1', port: config.port });
// Once the app can hear about them: runs cut off last time are marked, and waiting ones start.
await runner.resume();
// To the terminal only, not the log: a log may end up in a file a run can read.
process.stdout.write(
  `App token (X-Duet-Token), for the app or the Postman collection: ${tokens.app}\n`,
);
