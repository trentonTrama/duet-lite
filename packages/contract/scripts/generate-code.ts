// Writes src/generated from the spec. `--check` writes nothing, and fails if it's out of date.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const FOLDER = path.resolve(import.meta.dirname, '..');
const isCheck = process.argv.includes('--check');
const output = isCheck ? 'node_modules/.cache/generated' : 'src/generated';

const { status, stdout, stderr } = spawnSync('npx', ['openapi-ts', '--no-log-file'], {
  cwd: FOLDER,
  encoding: 'utf8',
  env: { ...process.env, CONTRACT_OUTPUT: output },
});
if (status !== 0) {
  console.error(`${stdout}${stderr}`);
  process.exit(1);
}
if (isCheck) {
  const diff = spawnSync('diff', ['-rq', output, 'src/generated'], {
    cwd: FOLDER,
    encoding: 'utf8',
  });
  if (diff.status !== 0) {
    console.error(`packages/contract is out of date. Run \`npm run contract\`.\n\n${diff.stdout}`);
    process.exit(1);
  }
}
