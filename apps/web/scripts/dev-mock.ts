// `npm run dev:web`: the mock API and the app together, stopped together.
import { spawn, type ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const web = fileURLToPath(new URL('..', import.meta.url));

const isApiUp = () =>
  fetch('http://127.0.0.1:4010/api/health').then(
    (response) => response.ok,
    () => false,
  );
// The events port streams forever, so only check that something listens there.
const isListening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });

// A mock someone already started (another checkout, `npm run mock`) is used as is, rather than
// failing on its ports. Half of one is something else, and reusing it would fail quietly.
const [apiUp, eventsUp] = await Promise.all([isApiUp(), isListening(4011)]);
if (apiUp !== eventsUp) {
  console.error(
    `Port ${apiUp ? '4010' : '4011'} is in use but ${apiUp ? '4011' : '4010'} isn't, so it isn't the mock. Stop what holds it and try again.`,
  );
  process.exit(1);
}
if (apiUp) console.log('Using the mock already running on 4010 and 4011.');

// Each child leads its own process group, so stopping reaches the mock and Vite themselves, not
// just the npm wrappers that started them.
const start = (command: string, args: string[], cwd: string) =>
  spawn(command, args, { cwd, stdio: 'inherit', detached: true });
const children: ChildProcess[] = [
  ...(apiUp ? [] : [start('npm', ['run', 'mock'], root)]),
  start('npx', ['vite'], web),
];

let stopping = false;
const stop = (code: number) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.pid !== undefined && child.exitCode === null) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    }
  }
  process.exitCode = code;
};
// A child stopped by a signal was stopped on purpose; one that exits by itself failed.
for (const child of children)
  child.on('exit', (code, signal) => {
    stop(signal ? 0 : (code ?? 1));
  });
process.on('SIGINT', () => {
  stop(0);
});
process.on('SIGTERM', () => {
  stop(0);
});
