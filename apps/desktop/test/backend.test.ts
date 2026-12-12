import { expect, test } from 'vitest';
import { startBackend, tokenIn, type BackendOptions } from '../src/backend.ts';

const TOKEN = 'ab'.repeat(24);

// A stand-in for apps/server/src/main.ts: logs, then prints the token line once it "listens".
const fakeBackend = (script: string, extra: Partial<BackendOptions> = {}) => {
  const lines: string[] = [];
  const started = startBackend({
    command: process.execPath,
    args: ['-e', script],
    cwd: process.cwd(),
    env: { ...process.env, GREETING: 'hello' },
    port: 4399,
    log: (line) => lines.push(line),
    ...extra,
  });
  return { started, lines };
};

const listening = `
  console.log('{"msg":"Server listening at http://127.0.0.1:4399"}');
  console.log('App token (X-Duet-Token), for the app or the Postman collection: ${TOKEN}');
  console.log('after ' + process.env.GREETING);
  setInterval(() => {}, 1000);
`;

test('gives the token and address once the backend listens, and never logs the token', async () => {
  const { started, lines } = fakeBackend(listening);
  const backend = await started;
  expect(backend.token).toBe(TOKEN);
  expect(backend.url).toBe('http://127.0.0.1:4399');
  await expect.poll(() => lines).toContain('after hello');
  expect(lines.join('\n')).not.toContain(TOKEN);
  await backend.stop();
});

test('stopping ends the process, by force if it ignores the request', async () => {
  const { started } = fakeBackend(`process.on('SIGTERM', () => {}); ${listening}`);
  const backend = await started;
  const exits: (number | null)[] = [];
  backend.onExit((code) => exits.push(code));
  const begun = Date.now();
  await backend.stop();
  expect(Date.now() - begun).toBeGreaterThanOrEqual(4000);
  // Stopping on purpose isn't a crash.
  expect(exits).toEqual([]);
}, 15_000);

test('says so when the backend stops by itself later', async () => {
  const { started } = fakeBackend(`${listening}; setTimeout(() => process.exit(3), 200);`);
  const backend = await started;
  const code = await new Promise((resolve) => {
    backend.onExit(resolve);
  });
  expect(code).toBe(3);
});

test('fails with what the backend said when it stops before listening', async () => {
  const { started } = fakeBackend(
    `console.error('DUET_DATA is in the old app’s data folder'); process.exit(1);`,
  );
  await expect(started).rejects.toThrow(
    /stopped as it started \(exit code 1\)[\s\S]*old app’s data folder/,
  );
});

test('fails when the command is missing', async () => {
  const { started } = fakeBackend('', { command: '/no/such/node' });
  await expect(started).rejects.toThrow(/Couldn't start the backend/);
});

test('gives up, and stops it, when it never listens', async () => {
  const { started } = fakeBackend('setInterval(() => {}, 1000);', { startTimeoutMs: 300 });
  await expect(started).rejects.toThrow(/didn't start within 0.3 seconds/);
});

test('ignores a token-like line that is not the token line', async () => {
  const { started, lines } = fakeBackend(`
    console.log('a log mentioning App token (X-Duet-Token) without one');
    ${listening}
  `);
  const backend = await started;
  expect(lines[0]).toContain('without one');
  await backend.stop();
});

test('also takes the token from the link the production start command prints', async () => {
  const { started, lines } = fakeBackend(`
    console.log('Open duet-lite: http://127.0.0.1:4399/?token=${TOKEN}');
    setInterval(() => {}, 1000);
  `);
  const backend = await started;
  expect(backend.token).toBe(TOKEN);
  expect(lines.join('\n')).not.toContain(TOKEN);
  await backend.stop();
});

test('the link says where the backend listens', async () => {
  const { started } = fakeBackend(`
    console.log('Open duet-lite: http://127.0.0.1:4555/?token=${TOKEN}');
    setInterval(() => {}, 1000);
  `);
  const backend = await started;
  expect(backend.url).toBe('http://127.0.0.1:4555');
  await backend.stop();
});

test('the token is blanked in later output, such as a logged page address', async () => {
  const { started, lines } = fakeBackend(`
    ${listening.replace('setInterval(() => {}, 1000);', '')}
    console.log('{"req":{"url":"/?token=${TOKEN}"}}');
    setInterval(() => {}, 1000);
  `);
  const backend = await started;
  await expect.poll(() => lines.join('\n')).toContain('/?token=<app token>');
  expect(lines.join('\n')).not.toContain(TOKEN);
  await backend.stop();
});

test('a failure carries the last thing the backend said, however fast it exits', async () => {
  for (let tries = 0; tries < 5; tries++) {
    const { started } = fakeBackend(`process.stderr.write('last words\\n'); process.exit(2);`);
    await expect(started).rejects.toThrow(/exit code 2\)\.\nlast words/);
  }
});

test('a link elsewhere, or without a real token, is not the token', () => {
  expect(tokenIn(`Open duet-lite: https://example.com/?token=${TOKEN}`)).toBeNull();
  expect(tokenIn('Open duet-lite: http://127.0.0.1:4399/?token=x')).toBeNull();
  expect(tokenIn('Open duet-lite: http://127.0.0.1:4399/')).toBeNull();
});
