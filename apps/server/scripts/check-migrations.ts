// `npm run db:check`: fails if the database would change without a migration, or a merged migration was edited.
import {
  changesSince,
  databaseChangedSince,
  hasRef,
  migrationProblems,
  schemaDrift,
} from './migrations.ts';

const base = process.env.MIGRATIONS_BASE ?? 'origin/main';
const problems: string[] = [];

if (hasRef(base)) {
  problems.push(
    ...migrationProblems(changesSince(base), () => databaseChangedSince(base, process.cwd())),
  );
} else if (process.env.CI) {
  // CI must compare with main, or an edited migration could slip through.
  problems.push(`Can't find ${base} to compare with. Check out the full history (fetch-depth: 0).`);
} else {
  console.warn(
    `Skipping the check against main: there's no ${base}. Run \`git fetch origin main\` to include it.`,
  );
}

const drift = schemaDrift(process.cwd());
if (drift) problems.push(drift);

if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`);
  process.exit(1);
}
