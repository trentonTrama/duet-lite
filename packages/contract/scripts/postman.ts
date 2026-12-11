// Runs the Postman CLI, which isn't an npm dependency because of its size (about 480 MB).
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { startNesting } from './mock-nesting.ts';
import { MOCK_SPEC_FILE, mockSpec } from './mock-spec.ts';
import { ROOT } from './spec.ts';

const MOCK_FOLDER = path.join(ROOT, 'postman/mocks/duet-lite-api');
const CLI = process.env.POSTMAN_CLI ?? 'postman';

function hasCli(): boolean {
  return spawnSync(CLI, ['--version']).status === 0;
}

export function requireCli(): void {
  if (hasCli()) return;
  console.error(
    'This needs the Postman CLI. No login needed:\n\n  npm install -g --ignore-scripts postman-cli@1.97.2\n',
  );
  process.exit(1);
}

const sha256 = (file: string) =>
  `sha256:${createHash('sha256').update(readFileSync(file)).digest('hex')}`;

// Whether the mock was made from the spec as it is now, and not edited since.
export function isMockCurrent(): boolean {
  const config = path.join(MOCK_FOLDER, 'config.yaml');
  if (!existsSync(config) || !existsSync(MOCK_SPEC_FILE)) return false;
  const { generatedFrom } = parse(readFileSync(config, 'utf8')) as {
    generatedFrom: { specHash: string; handlerHash: string };
  };
  return (
    readFileSync(MOCK_SPEC_FILE, 'utf8') === mockSpec() &&
    generatedFrom.specHash === sha256(MOCK_SPEC_FILE) &&
    generatedFrom.handlerHash === sha256(path.join(MOCK_FOLDER, 'default.js'))
  );
}

export function updateMock(): void {
  if (isMockCurrent()) return;
  requireCli();
  writeFileSync(MOCK_SPEC_FILE, mockSpec());
  const args = existsSync(MOCK_FOLDER)
    ? ['--update', MOCK_FOLDER, '--force']
    : [MOCK_SPEC_FILE, '--stateful', '-n', 'duet-lite-api', '-o', MOCK_FOLDER, '--port', '4010'];
  const { status, stdout, stderr } = spawnSync(CLI, ['mock', 'generate', ...args], {
    encoding: 'utf8',
  });
  if (status !== 0) {
    console.error(`${stdout}${stderr}`);
    process.exit(1);
  }
  console.log('Postman mock: updated');
}

type Mock = { stop: () => void; onExit: (callback: () => void) => void };

export async function startMock(port: number, showRequests: boolean): Promise<Mock> {
  const mockPort = port + 10_000; // Postman's own, behind ours
  const mock = spawn(
    CLI,
    ['mock', 'run', MOCK_FOLDER, '--no-history', '--port', String(mockPort)],
    {
      stdio: ['ignore', showRequests ? 'inherit' : 'ignore', 'inherit'],
      // The CLI starts the real mock as a child of its own, which outlives it. A group of their own
      // lets us stop both.
      detached: true,
    },
  );
  const { pid } = mock;
  if (pid === undefined) throw new Error('The Postman CLI did not start.');
  const stopPostman = () => {
    try {
      process.kill(-pid);
    } catch {
      // already stopped
    }
  };
  for (let i = 0; i < 100; i++) {
    if (mock.exitCode !== null) throw new Error(`The mock stopped. Is port ${mockPort} in use?`);
    const isUp = await fetch(`http://localhost:${mockPort}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (isUp) {
      const nesting = await startNesting(port, `http://localhost:${mockPort}`).catch(
        (error: unknown) => {
          stopPostman();
          throw error;
        },
      );
      const stop = () => {
        stopPostman();
        nesting.close();
        nesting.closeAllConnections();
      };
      return { stop, onExit: (callback) => mock.once('exit', callback) };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  stopPostman();
  throw new Error('The mock did not start within 20 seconds.');
}

// Not spawnSync: that would stop the mock, which is partly in this process, from answering.
export async function runCollection(baseUrl: string): Promise<number> {
  const run = spawn(
    CLI,
    [
      'collection',
      'run',
      path.join(ROOT, 'postman/collections/duet-lite-api'),
      '--environment',
      path.join(ROOT, 'postman/environments/local.environment.yaml'),
      '--env-var',
      `baseUrl=${baseUrl}`,
      ...(process.env.APP_TOKEN ? ['--env-var', `appToken=${process.env.APP_TOKEN}`] : []),
      ...(process.env.RUN_TOKEN ? ['--env-var', `runToken=${process.env.RUN_TOKEN}`] : []),
      '--no-report-events', // otherwise results are sent to Postman
    ],
    { stdio: 'inherit' },
  );
  const [status] = (await once(run, 'exit')) as [number | null];
  return status ?? 1;
}
