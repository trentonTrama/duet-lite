// For the Prisma CLI: `npm run db:migrate`. The database is the one the server uses, so it comes from the same
// config, which refuses the old app's data folder.
import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { loadConfig } from './src/config.ts';

const { dataFolder } = loadConfig();

export default defineConfig({
  schema: 'prisma/schema',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: `file:${path.join(dataFolder, 'duet.db')}` },
});
