// `npm run dev:web`: the mock API and the app together, stopped together.
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const web = fileURLToPath(new URL('..', import.meta.url));

// A mock someone already started (another checkout, `npm run mock`) is used as is, rather than
// failing on its port.
const isMockUp = await fetch('http://127.0.0.1:4010/api/health').then(
  (response) => response.ok,
  () => false,
);
if (isMockUp) console.log('Using the mock API already running on 4010.');

const children: ChildProcess[] = [
  ...(isMockUp ? [] : [spawn('npm', ['run', 'mock'], { cwd: root, stdio: 'inherit' })]),
  spawn('npx', ['vite'], { cwd: web, stdio: 'inherit' }),
];

let stopping = false;
const stop = (code: number) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
};
for (const child of children)
  child.on('exit', (code) => {
    stop(code ?? 1);
  });
process.on('SIGINT', () => {
  stop(0);
});
process.on('SIGTERM', () => {
  stop(0);
});
