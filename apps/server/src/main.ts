// Starts the server: `npm run dev:server`.
import { mkdirSync } from 'node:fs';
import { loadConfig } from './config.ts';
import { migrateDatabase, openDatabase } from './db/database.ts';
import { buildServer } from './http/server.ts';
import { Tokens } from './http/tokens.ts';
import { addStarterPromptsOnce } from './modules/prompts/starters.ts';

const config = loadConfig();
mkdirSync(config.dataFolder, { recursive: true });
// Before listening: if a migration fails this throws, and the server doesn't start on a database it can't use.
const { backup } = migrateDatabase(config);
if (backup) process.stdout.write(`Updated the database. The copy from before is in ${backup}\n`);
const db = openDatabase(config);
await addStarterPromptsOnce(db);
const tokens = new Tokens();
const app = await buildServer(config, db, { logger: true, tokens });
// This computer only: nothing else on the network may reach duet-lite.
await app.listen({ host: '127.0.0.1', port: config.port });
// To the terminal only, not the log: a log may end up in a file a run can read.
process.stdout.write(
  `App token (X-Duet-Token), for the app or the Postman collection: ${tokens.app}\n`,
);
