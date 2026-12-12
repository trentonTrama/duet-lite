// The start command, run as the desktop app runs it: a separate process with a fresh data folder.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';

const MAIN = path.resolve(import.meta.dirname, '../src/main.ts');

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  await new Promise((done) => server.close(done));
  return port;
}

async function start() {
  const data = mkdtempSync(path.join(tmpdir(), 'duet-main-'));
  const web = mkdtempSync(path.join(tmpdir(), 'duet-main-web-'));
  writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>duet-lite</title>');
  const port = await freePort();
  // Whatever the developer's shell has, so the test sees only what the desktop app would give it.
  const env = { ...process.env };
  delete env.DUET_DEV_ORIGIN;
  const child = spawn(process.execPath, [MAIN], {
    env: {
      ...env,
      PORT: String(port),
      DUET_DATA: data,
      // Relative, as `npm run start:server` gives it: the Prisma CLI reads the config from another folder.
      DUET_WEB: path.basename(web),
      NODE_ENV: 'production',
      DUET_EXIT_WITH_STDIN: '1',
    },
    cwd: path.dirname(web),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  child.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  const address = await new Promise<string>((resolve, reject) => {
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      const match = /^Open duet-lite: (\S+)$/m.exec(output);
      if (match?.[1]) resolve(match[1]);
    });
    child.on('exit', (code) => {
      reject(new Error(`Exited with ${String(code)} before it was ready:\n${output}`));
    });
  });
  return { child, address, port, data, output: () => output };
}

const exited = (child: ChildProcess) =>
  new Promise<number | null>((done) => {
    child.on('exit', done);
  });

test('migrates a new database, serves the page and the API on 127.0.0.1, and stops on SIGTERM', async () => {
  const { child, address, port, data, output } = await start();
  expect(existsSync(path.join(data, 'duet.db'))).toBe(true);
  const url = new URL(address);
  expect(url.origin).toBe(`http://127.0.0.1:${port}`);
  expect(url.searchParams.get('token')).toMatch(/\S{20,}/);

  const page = await fetch(address);
  expect(page.status).toBe(200);
  expect(await page.text()).toContain('<title>duet-lite</title>');
  const settings = await fetch(new URL('/api/app', url), {
    headers: { 'x-duet-token': url.searchParams.get('token') ?? '' },
  });
  expect(settings.status).toBe(200);

  const code = exited(child);
  child.kill('SIGTERM');
  expect(await code).toBe(0);
  expect(output()).toContain('Got SIGTERM: stopping.');
}, 60_000);

test('stops itself when the desktop app goes away and its pipe closes', async () => {
  const { child } = await start();
  const code = exited(child);
  child.stdin.end();
  expect(await code).toBe(0);
}, 60_000);
