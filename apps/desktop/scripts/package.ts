// `npm run package`: builds the desktop app as a Mac .app, in dist/desktop/.
//
// The app holds the same folders as the repository (apps/desktop, apps/server, apps/web/dist,
// packages/contract, the spec and the clean-transcript skill), so every path the code works out from its
// own file still holds. Its node_modules are the server's production dependencies only, installed afresh:
// the packaged backend runs on the app's own Electron, not on a Node the computer may not have.
import { packager } from '@electron/packager';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BETTER_SQLITE3 = '13.2.0';
const root = fileURLToPath(new URL('../../..', import.meta.url));
const out = path.join(root, 'dist/desktop');
const stage = path.join(out, 'stage');
const electron = path.join(root, 'node_modules/.bin/electron');
const electronVersion = (
  JSON.parse(readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')) as {
    version: string;
  }
).version;
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  version: string;
};

const run = (command: string, args: string[], cwd: string, env: Record<string, string> = {}) => {
  console.log(`> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed.`);
};

// Tests, development data and installed modules stay behind: the app installs its own below.
const LEFT_OUT = /(^|\/)(node_modules|test|\.dev-data|playwright-report|test-results)(\/|$)/;
const copy = (from: string) => {
  cpSync(path.join(root, from), path.join(stage, from), {
    recursive: true,
    filter: (source) => !LEFT_OUT.test(path.relative(root, source)),
  });
};

console.log('Building the page');
run('npm', ['run', 'build', '-w', '@duet-lite/web'], root);

console.log(`Gathering the app in ${stage}`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const from of [
  'apps/desktop/src',
  'apps/desktop/assets',
  'apps/desktop/package.json',
  'apps/server/src',
  'apps/server/prisma',
  'apps/server/prompts',
  'apps/server/hooks',
  'apps/server/prisma.config.ts',
  'apps/server/package.json',
  'apps/web/dist',
  'packages/contract/src',
  'packages/contract/package.json',
  'postman/specs/duet-lite-api.yaml',
  // Read by path in a meeting's summary run (apps/server/src/modules/runs/meeting-context.ts).
  '.claude/skills/clean-transcript',
]) {
  copy(from);
}
writeFileSync(
  path.join(stage, 'package.json'),
  `${JSON.stringify(
    {
      name: 'duet-lite',
      productName: 'duet-lite',
      version,
      private: true,
      type: 'module',
      main: 'apps/desktop/src/main.ts',
      // Only what the backend needs at run time: the web app is already built into apps/web/dist.
      workspaces: ['apps/server', 'packages/contract'],
      // better-sqlite3 12, which Prisma's adapter asks for, neither compiles against Electron 45's V8 nor
      // has a build for it. 13 is the same API on N-API, whose one prebuilt driver works in any Node,
      // Electron's included. Only the app gets it: development and CI keep the version they test.
      overrides: { 'better-sqlite3': BETTER_SQLITE3 },
    },
    null,
    2,
  )}\n`,
);

console.log("Installing the backend's modules");
// No lockfile: with one, npm ignores the override above. The server's direct dependencies are pinned.
// Its postinstall regenerates the Prisma client in place.
run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'], stage, {
  CHECKPOINT_DISABLE: '1',
});

console.log("Checking the database driver loads in Electron's Node");
run(
  electron,
  [
    '-e',
    "new (require('better-sqlite3'))(':memory:').prepare('select 1').get(); console.log('It loads.')",
  ],
  stage,
  { ELECTRON_RUN_AS_NODE: '1' },
);

console.log('Packaging');
const [appFolder] = await packager({
  dir: stage,
  out,
  name: 'duet-lite',
  appBundleId: 'dev.duetlite.desktop',
  appVersion: version,
  electronVersion,
  overwrite: true,
  // The server runs its TypeScript through Node's type stripping, which refuses files in an asar.
  asar: false,
  // The workspaces stay links into apps/ and packages/: Node strips types only outside node_modules.
  derefSymlinks: false,
  // Already only production modules, and pruning would drop the workspace links.
  prune: false,
});
rmSync(stage, { recursive: true, force: true });
console.log(`Built ${path.join(appFolder ?? out, 'duet-lite.app')}`);
