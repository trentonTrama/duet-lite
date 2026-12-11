// Starts the server: `npm run dev:server`.
import { mkdirSync } from 'node:fs';
import { loadConfig } from './config.ts';
import { buildServer } from './http/server.ts';
import { Tokens } from './http/tokens.ts';

const config = loadConfig();
mkdirSync(config.dataFolder, { recursive: true });
const tokens = new Tokens();
const app = await buildServer(config, { logger: true, tokens });
// This computer only: nothing else on the network may reach duet-lite.
await app.listen({ host: '127.0.0.1', port: config.port });
// To the terminal only, not the log: a log may end up in a file a run can read.
process.stdout.write(
  `App token (X-Duet-Token), for the app or the Postman collection: ${tokens.app}\n`,
);
