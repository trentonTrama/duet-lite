// Starts the server: `npm run dev:server` in development, `npm run start:server` to try it as the desktop app runs it.
//
// The desktop app runs this file with its own Node (ELECTRON_RUN_AS_NODE=1), with DUET_DATA, DUET_WEB (the built
// frontend), NODE_ENV=production and DUET_EXIT_WITH_STDIN=1, and standard input a pipe it keeps open. It waits for
// the line `Open duet-lite: <address>` and loads that address. To stop the server it sends SIGTERM; if it crashes
// instead, the pipe closes and the server stops itself.
import { mkdirSync } from 'node:fs';
import { loadConfig } from './config.ts';
import { migrateDatabase, openDatabase } from './db/database.ts';
import { Events } from './http/events.ts';
import { buildServer } from './http/server.ts';
import { Tokens } from './http/tokens.ts';
import { watchDocuments } from './modules/documents/watcher.ts';
import { addStarterPromptsOnce } from './modules/prompts/starters.ts';
import { scheduleStarter } from './modules/runs/schedule-runs.ts';
import { endNamingLeftOver } from './modules/runs/task-follow-ups.ts';
import { linkPeopleOnce } from './modules/people/match.ts';
import { Scheduler } from './modules/schedules/scheduler.ts';
import { Runner } from './runner/runner.ts';
import { stopper, stopWhenAsked } from './shutdown.ts';

const config = loadConfig();
mkdirSync(config.dataFolder, { recursive: true });
// Before listening: if a migration fails this throws, and the server doesn't start on a database it can't use.
const { backup } = migrateDatabase(config);
if (backup) process.stdout.write(`Updated the database. The copy from before is in ${backup}\n`);
const tokens = new Tokens();
const events = new Events();
const db = openDatabase(config);
await addStarterPromptsOnce(db);
// After the starters, which take a database with no settings yet to be a new one.
await linkPeopleOnce(db);
await endNamingLeftOver(db);
const runner = new Runner({ config, db, events, tokens });
// Schedules start their runs through the runner, once it's resumed below. It stops first when the server closes.
const scheduler = new Scheduler(db, events, scheduleStarter(db, runner));
const app = await buildServer(config, db, { logger: true, tokens, events, runner, scheduler });
// Claude and the user's editor change documents' files directly: their records follow.
const documents = watchDocuments(config, db, events);
app.addHook('onClose', (_app, done) => {
  documents.close();
  done();
});
const say = (message: string) => process.stdout.write(`${message}\n`);
// Before listening, so a stop that comes while it starts up still closes the database.
stopWhenAsked(stopper({ app, db, exit: (code) => process.exit(code), say }), config);

try {
  // This computer only: nothing else on the network may reach duet-lite.
  await app.listen({ host: '127.0.0.1', port: config.port });
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
  say(`Port ${config.port} is already in use. Is duet-lite already running?`);
  documents.close();
  await db.$disconnect();
  process.exit(1);
}
// Once the app can hear about them: runs cut off last time are marked, and waiting ones start.
await runner.resume();
// After the runner: a time missed while duet-lite was closed catches up now.
scheduler.start();
// To the terminal only, not the log: a log may end up in a file a run can read.
say(`App token (X-Duet-Token), for the app or the Postman collection: ${tokens.app}`);
// Last, once it's listening: the desktop app waits for this line and opens its address.
if (config.webFolder) say(`Open duet-lite: http://127.0.0.1:${config.port}/?token=${tokens.app}`);
