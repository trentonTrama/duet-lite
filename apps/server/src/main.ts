// Starts the server: `npm run dev:server`.
import { mkdirSync } from 'node:fs';
import { loadConfig } from './config.ts';
import { buildServer } from './http/server.ts';

const config = loadConfig();
mkdirSync(config.dataFolder, { recursive: true });
const app = await buildServer(config, { logger: true });
// This computer only: nothing else on the network may reach duet-lite.
await app.listen({ host: '127.0.0.1', port: config.port });
