import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildServer } from '../src/http/server.ts';
import { testDatabase } from './database.ts';

// A stand-in for `apps/web/dist`, with a secret beside it that must stay out of reach.
const parent = mkdtempSync(path.join(tmpdir(), 'duet-web-'));
const web = path.join(parent, 'dist');
mkdirSync(path.join(web, 'assets'), { recursive: true });
writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>duet-lite</title>');
writeFileSync(path.join(web, 'favicon.svg'), '<svg/>');
writeFileSync(path.join(web, 'assets', 'index-abc123.js'), 'export {};');
writeFileSync(path.join(web, '.env'), 'SECRET=1');
writeFileSync(path.join(parent, 'secret.txt'), 'outside');

const { config, db } = await testDatabase();
const app = await buildServer({ ...config, webFolder: web }, db);
beforeAll(() => app.ready());
afterAll(() => app.close());

const get = (url: string, headers: InjectOptions['headers'] = {}) =>
  app.inject({ method: 'GET', url, headers: { host: '127.0.0.1:4320', ...headers } });

test('serves the page at its root, never kept stale', async () => {
  const response = await get('/');
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toMatch(/^text\/html/);
  expect(response.headers['cache-control']).toBe('no-cache');
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  expect(response.body).toContain('<title>duet-lite</title>');
});

test("serves the page for the app's own addresses, which it routes itself", async () => {
  for (const url of ['/t/12', '/c/3', '/?token=abc', '/t/12/a/notes/plan.md']) {
    const response = await get(url, { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' });
    expect(response.statusCode, url).toBe(200);
    expect(response.body, url).toContain('<title>duet-lite</title>');
  }
});

test('serves built files, and lets the browser keep the ones named by their contents', async () => {
  const script = await get('/assets/index-abc123.js');
  expect(script.statusCode).toBe(200);
  expect(script.headers['content-type']).toMatch(/javascript/);
  expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable');

  const icon = await get('/favicon.svg');
  expect(icon.statusCode).toBe(200);
  expect(icon.headers['cache-control']).toBe('no-cache');
});

test('answers a missing script or image with a 404, not the page', async () => {
  const response = await get('/assets/missing.js', { accept: '*/*' });
  expect(response.statusCode).toBe(404);
  expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
});

test('keeps the API: its operations answer, and its unknown addresses are a JSON 404', async () => {
  expect((await get('/api/health')).json()).toMatchObject({ status: 'ok' });
  for (const url of ['/api/nothing-here', '/api']) {
    const response = await get(url);
    expect(response.statusCode, url).toBe(404);
    expect(response.json(), url).toMatchObject({ error: { code: 'not_found' } });
  }
});

test('never serves hidden files or anything outside the folder', async () => {
  for (const url of [
    '/.env',
    '/../secret.txt',
    '/%2e%2e/secret.txt',
    '/assets/..%2f..%2fsecret.txt',
  ]) {
    const response = await get(url);
    expect(response.body, url).not.toMatch(/SECRET|outside/);
    expect(response.statusCode, url).toBeGreaterThanOrEqual(400);
  }
});

test('refuses the page to another website and to a wrong Host, as it does the API', async () => {
  expect((await get('/', { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
  expect((await get('/', { origin: 'https://example.com' })).statusCode).toBe(403);
  expect((await get('/', { host: 'evil.example:4320' })).statusCode).toBe(403);
  // The page's own module scripts carry its Origin, and must still load.
  const own = await get('/assets/index-abc123.js', {
    origin: 'http://127.0.0.1:4320',
    'sec-fetch-site': 'same-origin',
  });
  expect(own.statusCode).toBe(200);
});

test('serves no page when no frontend was given', async () => {
  const apiOnly = await buildServer(config, db);
  const response = await apiOnly.inject({
    method: 'GET',
    url: '/',
    headers: { host: '127.0.0.1:4320' },
  });
  expect(response.statusCode).toBe(404);
  await apiOnly.close();
});
