import { readFileSync } from 'node:fs';
import type { FullConfig } from '@playwright/test';

// The mock fills each kind of record with its examples the first time it's asked for one. Two first
// requests at once can lose a record (on a fresh mock, TODO #12 now and then), and the tests that
// count on it fail. So ask for each kind once, one at a time, before any test runs.
const mock = readFileSync(
  new URL('../../../postman/mocks/duet-lite-api/default.js', import.meta.url),
  'utf8',
);
const lists = [
  ...new Set([...mock.matchAll(/__seed\('(\/api\/[\w-]+)'/g)].flatMap((m) => m.slice(1))),
];

export default async function warmMock(config: FullConfig) {
  const base = config.projects[0]?.use.baseURL ?? 'http://127.0.0.1:5173';
  for (const list of lists) {
    // Any token will do for the mock; without one it refuses before filling anything.
    const response = await fetch(base + list, { headers: { 'x-duet-token': 'e2e' } });
    // 405: a kind that can't be listed, so a test can't read it before writing it either.
    if (!response.ok && response.status !== 405)
      throw new Error(`The mock answered ${String(response.status)} to ${list}.`);
  }
}
