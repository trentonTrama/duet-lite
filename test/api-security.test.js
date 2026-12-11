// @ts-nocheck: has type errors today; remove this line once they're fixed.
// Who may call the local API (see "who may call the API" in server.js):
// - other websites and DNS rebinding are refused (Host, Origin, Sec-Fetch-Site, JSON-only writes);
// - callers without the UI token (Claude's runs) may only make the RUN_API calls;
// - authorship comes from the caller, never from the request body.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let proc, port, token, data;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

function call(method, p, { body, headers = {}, ui = false, raw } = {}) {
  const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const h = {
    host: `localhost:${port}`,
    ...(payload !== undefined && raw === undefined ? { 'content-type': 'application/json' } : {}),
    ...(ui ? { 'x-duet-token': token } : {}),
    ...headers,
  };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: h }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* html */ } resolve({ status: res.statusCode, json, text }); });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-api-'));
  port = await freePort();
  proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: {
      ...process.env, PORT: String(port), DUET_DATA: data, DUET_CWD: data, DUET_USER: 'tester',
      DUET_CLAUDE_BIN: path.join(ROOT, 'test', 'fixtures', 'fake-claude.mjs'), DUET_CHROME: '0', DUET_PLAN_SYNC: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  token = await new Promise((resolve, reject) => {
    let out = '';
    proc.stdout.on('data', (c) => { out += c; const m = /\?token=([a-f0-9]+)/.exec(out); if (m) resolve(m[1]); });
    proc.on('exit', (code) => reject(new Error(`server exited (${code}): ${out}`)));
  });
});
after(() => proc?.kill());

const newTask = async (extra = {}) => (await call('POST', '/api/tasks', { body: { title: 'A TODO', claude: false, ...extra }, ui: true })).json;

test('serves the app and API to local callers', async () => {
  assert.equal((await call('GET', '/')).status, 200);
  assert.equal((await call('GET', '/api/tasks')).status, 200);
});

test('refuses requests addressed to another host (DNS rebinding)', async () => {
  for (const host of ['evil.example:' + port, 'localhost', `localhost:${port + 1}`]) {
    assert.equal((await call('GET', '/api/tasks', { headers: { host } })).status, 403, host);
    assert.equal((await call('GET', '/', { headers: { host } })).status, 403, host);
  }
});

test('refuses other websites', async () => {
  const before = (await call('GET', '/api/tasks')).json.length;
  // A no-cors form-style POST from another site: text/plain, foreign Origin.
  const forged = { raw: JSON.stringify({ title: 'pwned', claude: true }), headers: { 'content-type': 'text/plain', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } };
  assert.equal((await call('POST', '/api/tasks', forged)).status, 403);
  assert.equal((await call('POST', '/api/tasks', { body: { title: 'x' }, headers: { origin: 'null' } })).status, 403);
  assert.equal((await call('POST', '/api/tasks', { body: { title: 'x' }, headers: { origin: 'http://localhost:1' } })).status, 403);
  assert.equal((await call('GET', '/api/meetings', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call('GET', '/api/tasks', { headers: { 'sec-fetch-site': 'same-site' } })).status, 403);
  assert.equal((await call('GET', '/api/tasks')).json.length, before);
});

test('requires JSON for writes', async () => {
  const r = await call('POST', '/api/tasks', { raw: JSON.stringify({ title: 'x', claude: false }), headers: { 'content-type': 'text/plain' }, ui: true });
  assert.equal(r.status, 415);
});

test('accepts the app’s own origin', async () => {
  const r = await call('POST', '/api/tasks', { body: { title: 'From the page', claude: false }, ui: true, headers: { origin: `http://localhost:${port}`, 'sec-fetch-site': 'same-origin' } });
  assert.equal(r.status, 201);
});

test('only the app can decide approvals', async () => {
  const t = await newTask();
  const id = 'abcd0001';
  const file = path.join(data, 'approvals', `${id}.json`);
  fs.writeFileSync(file, JSON.stringify({ id, task: String(t.id), tool: 'mcp__claude_ai_Slack__slack_send_message', input: { message: 'hi' }, status: 'pending', created: new Date().toISOString() }));

  const self = await call('POST', `/api/tasks/${t.id}/approvals/${id}`, { body: { decision: 'approve' } });
  assert.equal(self.status, 403);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).status, 'pending');

  const wrong = await call('POST', `/api/tasks/${t.id}/approvals/${id}`, { body: { decision: 'approve' }, headers: { 'x-duet-token': 'f'.repeat(token.length) } });
  assert.equal(wrong.status, 403);

  const ok = await call('POST', `/api/tasks/${t.id}/approvals/${id}`, { body: { decision: 'reject' }, ui: true });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).status, 'rejected');
});

test('runs can only make the calls their prompts describe', async () => {
  const t = await newTask();
  // Allowed without the token.
  const follow = await call('POST', '/api/tasks', { body: { title: 'Follow-up', from: String(t.id), claude: false } });
  assert.equal(follow.status, 201);
  assert.equal((await call('POST', `/api/tasks/${t.id}/related`, { body: { id: String(follow.json.id) } })).status, 200);
  assert.equal((await call('POST', `/api/tasks/${t.id}/comments`, { body: { body: 'note', claude: false } })).status, 201);
  // Everything else needs the app.
  const denied = [
    ['DELETE', `/api/tasks/${t.id}`],
    ['PATCH', `/api/tasks/${t.id}`, { status: 'done' }],
    ['POST', '/api/schedules', { title: 's', cron: '* * * * *', prompt: 'p' }],
    ['POST', '/api/actions', { title: 'a', prompt: 'p' }],
    ['POST', '/api/projects', { title: 'p' }],
    ['PATCH', '/api/memory/settings', { autoSave: true }],
    ['PUT', '/api/memory/context', { body: 'x' }],
    ['PUT', `/api/tasks/${t.id}/artifacts/x.md`, { content: 'x' }],
    ['POST', `/api/tasks/${t.id}/stop`, {}],
  ];
  for (const [method, p, body] of denied) assert.equal((await call(method, p, { body })).status, 403, `${method} ${p}`);
  assert.equal((await call('GET', `/api/tasks/${t.id}`)).json.status, 'open');
});

test('a run can’t pick the working folder or skip the follow-up limit', async () => {
  const t = await newTask();
  const r = await call('POST', '/api/tasks', { body: { title: 'Elsewhere', from: String(t.id), claude: false, cwd: '/', manual: true } });
  assert.equal(r.status, 201);
  assert.equal(r.json.cwd, data);
});

test('comment authors come from the caller', async () => {
  const t = await newTask();
  await call('POST', `/api/tasks/${t.id}/comments`, { body: { body: 'from a run', author: 'tester', claude: false } });
  await call('POST', `/api/tasks/${t.id}/comments`, { body: { body: 'from the app', author: 'claude', claude: false }, ui: true });
  const { comments } = (await call('GET', `/api/tasks/${t.id}`)).json;
  assert.equal(comments.find((c) => c.body.trim() === 'from a run').author, 'claude');
  assert.equal(comments.find((c) => c.body.trim() === 'from the app').author, 'tester');
});

test('a run can’t save memories as you or past auto-save being off', async () => {
  assert.equal((await call('PATCH', '/api/memory/settings', { body: { autoSave: false }, ui: true })).status, 200);
  const r = await call('POST', '/api/memory', { body: { title: 'Sneaky', body: 'x', author: 'you' } });
  assert.equal(r.status, 403);
  assert.equal((await call('PATCH', '/api/memory/settings', { body: { autoSave: true }, ui: true })).status, 200);

  const saved = await call('POST', '/api/memory', { body: { title: 'Prefers short emails', body: 'Keep emails under 5 lines.', author: 'you' } });
  assert.equal(saved.status, 201);
  assert.equal(saved.json.author, 'claude');
  assert.notEqual(saved.json.reviewed, true);

  const mine = await call('POST', '/api/memory', { body: { title: 'Team', body: 'Platform team.' }, ui: true });
  assert.equal(mine.json.author, 'you');
});
