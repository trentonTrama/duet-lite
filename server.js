#!/usr/bin/env node
// Duet-lite: a tiny local, file-system backed threaded task tracker where every
// task is a Claude Code CLI session. Zero dependencies.
// Run: node server.js  (then open http://localhost:4317)

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verdict } from './hooks/policy.js';
import { parseCron, nextRun, describeCron } from './lib/cron.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(process.env.DUET_DATA || path.join(ROOT, 'data'));
const TASKS = path.join(DATA, 'tasks');
const PORT = Number(process.env.PORT || 4317);
const USER = process.env.DUET_USER || os.userInfo().username;
const STATUSES = ['open', 'in-progress', 'blocked', 'done'];

// Claude CLI settings
const CLAUDE_BIN = process.env.DUET_CLAUDE_BIN || 'claude';
const CLAUDE_AUTHOR = 'claude';
const DEFAULT_CWD = path.resolve(process.env.DUET_CWD || process.cwd());
// auto: a classifier approves safe actions and blocks risky ones; anything that
// would still need a human prompt is denied (nobody is there to answer in -p mode).
const PERMISSION_MODE = process.env.DUET_PERMISSION_MODE || 'auto';
const USE_CHROME = process.env.DUET_CHROME !== '0';
const EXTRA_ARGS = (process.env.DUET_CLAUDE_ARGS || '').split(/\s+/).filter(Boolean);
const POLICY_FILE = path.join(ROOT, 'claude-policy.md');
// Inside Electron, process.execPath is the Electron binary; ELECTRON_RUN_AS_NODE makes it act as plain Node.
const NODE_CMD = process.versions.electron ? `ELECTRON_RUN_AS_NODE=1 "${process.execPath}"` : `"${process.execPath}"`;
const HOOK_SETTINGS = JSON.stringify({
  hooks: {
    PreToolUse: [{ matcher: 'mcp__.*', hooks: [{ type: 'command', command: `${NODE_CMD} "${path.join(ROOT, 'hooks', 'drafts-only.js')}"` }] }],
  },
});

// Second, independent guard for the drafts-only policy: tools the policy blocks are
// removed from Claude entirely via --disallowedTools. The list is learned from each
// run's tool list (so newly connected tools are picked up) and kept on disk.
const BLOCKED_FILE = path.join(DATA, 'blocked-tools.json');
const blockedTools = new Set();
try { for (const t of JSON.parse(fs.readFileSync(BLOCKED_FILE, 'utf8'))) blockedTools.add(t); } catch { /* first run */ }
function learnBlocked(tools = []) {
  let added = false;
  for (const t of tools) if (!blockedTools.has(t) && verdict(t)) { blockedTools.add(t); added = true; }
  if (added) fs.writeFileSync(BLOCKED_FILE, JSON.stringify([...blockedTools].sort(), null, 2) + '\n');
}

// The child `claude` must behave like a fresh terminal session, not inherit the
// state of whatever launched this server (e.g. the Claude desktop app sets vars that
// make MCP connections non-blocking or hand auth refresh to the parent).
function childEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDE|CLAUDECODE|MCP_|ELECTRON_)/.test(k) || ['DISABLE_MICROCOMPACT', 'DISABLE_AUTOUPDATER'].includes(k)) continue;
    env[k] = v;
  }
  env.MCP_CONNECTION_NONBLOCKING = 'false'; // wait for MCP servers before the first turn
  env.ENABLE_CLAUDEAI_MCP_SERVERS = 'true'; // include claude.ai connectors (Slack, Jira, ...)
  return env;
}

fs.mkdirSync(TASKS, { recursive: true });

// ---------- frontmatter ----------
function parseDoc(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  if (!m) return { meta: {}, body: text.trim() };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: m[2].trim() };
}

function serializeDoc(meta, body) {
  const head = Object.entries(meta)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${String(v).replace(/\n/g, ' ')}`)
    .join('\n');
  return `---\n${head}\n---\n\n${(body || '').trim()}\n`;
}

async function writeAtomic(file, content) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, content);
  await fsp.rename(tmp, file);
}

// ---------- storage ----------
const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'task';

async function taskDirs() {
  const entries = await fsp.readdir(TASKS, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory() && /^\d+/.test(e.name)).map((e) => e.name).sort();
}

async function findTaskDir(id) {
  const num = String(parseInt(id, 10));
  if (num === 'NaN') return null;
  const dirs = await taskDirs();
  const hit = dirs.find((d) => String(parseInt(d, 10)) === num);
  return hit ? path.join(TASKS, hit) : null;
}

// ---------- projects ----------
// data/projects/<0001-slug>/project.md   frontmatter: id, key (e.g. ACME), title, status, cwd, context; body = brief
// context: a folder of reference material (notes, specs, past decks) Claude can read on every TODO in the project.
// A project groups TODOs for a larger body of work. Its brief is shared with Claude on every TODO in it.
const PROJECTS = path.join(DATA, 'projects');
fs.mkdirSync(PROJECTS, { recursive: true });
const PROJECT_STATUSES = ['active', 'paused', 'done'];

async function projectDirs() {
  const entries = await fsp.readdir(PROJECTS, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory() && /^\d+/.test(e.name)).map((e) => e.name).sort();
}
async function findProjectDir(ref) {
  if (ref == null || ref === '') return null;
  const want = String(ref).trim();
  for (const d of await projectDirs()) {
    const dir = path.join(PROJECTS, d);
    if (String(parseInt(d, 10)) === String(parseInt(want, 10))) return dir;
    try { if ((await readProjectMeta(dir)).meta.key?.toUpperCase() === want.toUpperCase()) return dir; } catch { /* skip */ }
  }
  return null;
}
async function readProjectMeta(dir) {
  return parseDoc(await fsp.readFile(path.join(dir, 'project.md'), 'utf8'));
}
async function readProject(dir, tasks = null) {
  const { meta, body } = await readProjectMeta(dir);
  const id = meta.id || String(parseInt(path.basename(dir), 10));
  const mine = (tasks || []).filter((t) => t.project === id);
  return {
    id, key: meta.key || `P${id}`, title: meta.title || path.basename(dir),
    status: PROJECT_STATUSES.includes(meta.status) ? meta.status : 'active',
    cwd: meta.cwd || null, context: meta.context || null, body, created: meta.created || null, updated: meta.updated || null,
    dir: path.relative(DATA, dir),
    counts: tasks ? {
      total: mine.length, done: mine.filter((t) => t.status === 'done').length,
      open: mine.filter((t) => t.status !== 'done').length, unread: mine.filter((t) => t.unread > 0).length,
      running: mine.filter((t) => t.agent?.running).length,
    } : null,
    lastActivity: mine.reduce((m, t) => (String(t.lastActivity) > m ? String(t.lastActivity) : m), meta.updated || meta.created || ''),
  };
}
// Files in a project's context folder, for the project page and Claude's prompt. Skips hidden and dependency folders.
const CONTEXT_SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', 'dist', 'build']);
async function listContextFiles(root, limit = 300) {
  const out = [];
  let truncated = false;
  async function walk(dir, depth) {
    if (depth > 6) return;
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.name.startsWith('.') || CONTEXT_SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (e.isFile()) {
        if (out.length >= limit) { truncated = true; return; }
        let st = null; try { st = await fsp.stat(full); } catch { /* gone */ }
        out.push({ path: path.relative(root, full), size: st?.size ?? 0, modified: st?.mtime?.toISOString() || null });
      }
      if (truncated) return;
    }
  }
  await walk(root, 0);
  return { files: out, truncated };
}
async function listProjects() {
  const tasks = await listTasks();
  const out = [];
  for (const d of await projectDirs()) { try { out.push(await readProject(path.join(PROJECTS, d), tasks)); } catch { /* skip */ } }
  return out;
}
// A short, unique, uppercase key from the title: "Acme renewal" → ACME, "Q3 board deck" → BOARD.
async function suggestKey(title, taken) {
  const words = String(title).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const STOP = new Set(['THE', 'A', 'AN', 'MY', 'OUR', 'NEW', 'PROJECT']);
  const first = words.find((w) => !STOP.has(w) && /^[A-Z]/.test(w));
  let base = first && first.length >= 3 ? first.slice(0, 5) : words.map((w) => w[0]).join('').slice(0, 5);
  if (!/^[A-Z]/.test(base)) base = `P${base}`;
  if (base.length < 2) base = (words.join('') + 'PRJ').slice(0, 3);
  let key = base, n = 2;
  while (taken.has(key)) key = `${base}${n++}`;
  return key;
}
async function cleanProject({ key, title, status, cwd, context }, partial, selfId = null) {
  const out = {};
  if (!partial || title !== undefined) {
    if (!String(title || '').trim()) throw httpError(400, 'title is required');
    out.title = String(title).trim();
  }
  if (status !== undefined) {
    if (!PROJECT_STATUSES.includes(status)) throw httpError(400, `status must be one of ${PROJECT_STATUSES.join(', ')}`);
    out.status = status;
  }
  if (key !== undefined && String(key).trim()) {
    out.key = String(key).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(out.key)) throw httpError(400, 'key must be 2–10 letters or digits, starting with a letter');
    for (const p of await listProjectsLite()) if (p.key === out.key && p.id !== selfId) throw httpError(400, `${out.key} is already used by "${p.title}"`);
  }
  if (cwd !== undefined) {
    const raw = String(cwd || '').trim();
    if (raw) {
      out.cwd = path.resolve(raw.replace(/^~(?=$|\/)/, os.homedir()));
      if (!fs.existsSync(out.cwd)) throw httpError(400, `working directory does not exist: ${out.cwd}`);
    } else out.cwd = '';
  }
  if (context !== undefined) {
    const raw = String(context || '').trim();
    if (raw) {
      out.context = path.resolve(raw.replace(/^~(?=$|\/)/, os.homedir()));
      let st = null; try { st = fs.statSync(out.context); } catch { /* missing */ }
      if (!st) throw httpError(400, `context folder does not exist: ${out.context}`);
      if (!st.isDirectory()) throw httpError(400, `context folder is not a folder: ${out.context}`);
    } else out.context = '';
  }
  return out;
}
async function listProjectsLite() {
  const out = [];
  for (const d of await projectDirs()) { try { out.push(await readProject(path.join(PROJECTS, d))); } catch { /* skip */ } }
  return out;
}
async function createProject(input) {
  const c = await cleanProject(input, false);
  const existing = await listProjectsLite();
  const key = c.key || await suggestKey(c.title, new Set(existing.map((p) => p.key)));
  const id = String(existing.reduce((max, p) => Math.max(max, parseInt(p.id, 10) || 0), 0) + 1);
  const dir = path.join(PROJECTS, `${id.padStart(4, '0')}-${slugify(c.title)}`);
  await fsp.mkdir(dir, { recursive: true });
  const now = new Date().toISOString();
  await writeAtomic(path.join(dir, 'project.md'), serializeDoc({
    id, key, title: c.title, status: c.status || 'active', cwd: c.cwd || undefined, context: c.context || undefined, created: now, updated: now,
  }, input.body || ''));
  return readProject(dir, await listTasks());
}
async function updateProject(ref, patch) {
  const dir = await findProjectDir(ref);
  if (!dir) throw httpError(404, 'project not found');
  const { meta, body } = await readProjectMeta(dir);
  const c = await cleanProject(patch, true, meta.id);
  for (const k of ['title', 'status', 'key']) if (c[k] !== undefined) meta[k] = c[k];
  if (c.cwd !== undefined) { if (c.cwd) meta.cwd = c.cwd; else delete meta.cwd; }
  if (c.context !== undefined) { if (c.context) meta.context = c.context; else delete meta.context; }
  meta.updated = new Date().toISOString();
  await writeAtomic(path.join(dir, 'project.md'), serializeDoc(meta, patch.body !== undefined ? patch.body : body));
  return readProject(dir, await listTasks());
}
async function deleteProject(ref) {
  const dir = await findProjectDir(ref);
  if (!dir) throw httpError(404, 'project not found');
  const { meta } = await readProjectMeta(dir);
  const id = meta.id || String(parseInt(path.basename(dir), 10));
  // TODOs stay; they just leave the project.
  for (const t of await listTasks()) if (t.project === id) await writeTaskMeta(path.join(DATA, t.dir), (m) => { delete m.project; });
  await fsp.rm(dir, { recursive: true, force: true });
}
// Resolve a project reference (id or key) to its id; null clears it.
async function projectIdFor(ref) {
  if (ref == null || ref === '') return null;
  const dir = await findProjectDir(ref);
  if (!dir) throw httpError(400, `no project ${ref}`);
  return (await readProjectMeta(dir)).meta.id || String(parseInt(path.basename(dir), 10));
}

async function readComments(dir) {
  const cdir = path.join(dir, 'comments');
  let files = [];
  try { files = (await fsp.readdir(cdir)).filter((f) => f.endsWith('.md')).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    const { meta, body } = parseDoc(await fsp.readFile(path.join(cdir, f), 'utf8'));
    out.push({
      id: meta.id || f.replace(/\.md$/, ''),
      parent: meta.parent || null,
      title: meta.title || null, // thread title, when Claude split a reply into threads
      // A comment on an artifact: which file, which section (heading; "" = whole document), what passage.
      doc: meta.doc || null,
      anchor: meta.doc ? meta.anchor || '' : null,
      quote: meta.quote || null,
      author: meta.author || 'unknown',
      created: meta.created || null,
      error: meta.error === 'true',
      system: meta.system === 'true',
      cost: meta.cost ? Number(meta.cost) : undefined,
      artifacts: meta.artifacts ? meta.artifacts.split('|').map((s) => ({ name: s.slice(1), change: s[0] === '+' ? 'new' : 'updated' })) : [],
      body,
      file: path.relative(DATA, path.join(cdir, f)),
    });
  }
  return out;
}

// ---------- artifacts & links ----------
// Artifacts are plain files in <task>/artifacts/ (subfolders allowed). Claude is told
// to save generated resources there; you can edit them in the UI or any editor.
const TEXT_EXT = /\.(md|markdown|txt|csv|tsv|json|ya?ml|html?|xml|js|ts|py|sh|sql|log|ini|toml)$/i;
const MIME = {
  md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values',
  json: 'application/json', html: 'text/html', htm: 'text/html', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', pdf: 'application/pdf',
};
const artifactsDir = (dir) => path.join(dir, 'artifacts');

function safeArtifactPath(dir, name) {
  const root = artifactsDir(dir);
  const full = path.resolve(root, String(name || ''));
  if (!full.startsWith(root + path.sep)) throw httpError(400, 'bad artifact name');
  return full;
}

async function listArtifacts(dir) {
  const root = artifactsDir(dir);
  const out = [];
  async function walk(d) {
    let entries = [];
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.endsWith('.tmp')) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) { await walk(full); continue; }
      const st = await fsp.stat(full);
      out.push({ name: path.relative(root, full), size: st.size, modified: st.mtime.toISOString(), text: TEXT_EXT.test(e.name) });
    }
  }
  await walk(root);
  return out.sort((a, b) => b.modified.localeCompare(a.modified));
}

const URL_RE = /\[([^\]]{1,200})\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>()"'`\]]+[^\s<>()"'`\].,;:!?])/g;
function extractLinks(text, source, into) {
  for (const m of String(text || '').matchAll(URL_RE)) {
    const url = m[2] || m[3];
    const label = m[1] || null;
    const hit = into.get(url);
    if (hit) { if (!hit.text && label) hit.text = label; hit.sources.push(source); }
    else into.set(url, { url, text: label, sources: [source] });
  }
}

async function collectLinks(dir, body, comments, artifacts) {
  const links = new Map();
  extractLinks(body, { type: 'description' }, links);
  for (const c of comments) extractLinks(c.body, { type: 'comment', id: c.id, author: c.author, created: c.created }, links);
  for (const a of artifacts) {
    if (!a.text || a.size > 2e6) continue;
    try { extractLinks(await fsp.readFile(path.join(artifactsDir(dir), a.name), 'utf8'), { type: 'artifact', name: a.name }, links); } catch { /* ignore */ }
  }
  // Newest mention first.
  const when = (l) => l.sources.map((s) => s.created || '').sort().at(-1) || '';
  return [...links.values()].sort((a, b) => when(b).localeCompare(when(a)));
}

async function snapshotArtifacts(dir) {
  return new Map((await listArtifacts(dir)).map((a) => [a.name, a.modified]));
}
function diffArtifacts(before, after) {
  const changes = [];
  for (const [name, mod] of after) {
    if (!before.has(name)) changes.push(`+${name}`);
    else if (before.get(name) !== mod) changes.push(`~${name}`);
  }
  return changes;
}

const LESSONS_FILE = 'lessons-learned.md';
async function readArtifactText(dir, name) {
  try { return await fsp.readFile(path.join(artifactsDir(dir), name), 'utf8'); } catch { return null; }
}
async function readPlan(dir) {
  try { return await fsp.readFile(path.join(artifactsDir(dir), 'action-plan.md'), 'utf8'); } catch { return null; }
}

async function readTaskMeta(dir) {
  return parseDoc(await fsp.readFile(path.join(dir, 'task.md'), 'utf8'));
}

async function readTask(dir, withComments = true) {
  const { meta, body } = await readTaskMeta(dir);
  const comments = await readComments(dir);
  const artifacts = await listArtifacts(dir);
  const name = path.basename(dir);
  const id = meta.id || String(parseInt(name, 10));
  const run = runs.get(id);
  const links = withComments ? await collectLinks(dir, body, comments, artifacts) : null;
  const planText = artifacts.some((a) => a.name === PLAN_FILE) ? await readPlan(dir) : null;
  // Unread = anything Claude or the scheduler posted since you last opened the task.
  const lastRead = meta.lastRead || meta.created || '';
  const unread = comments.filter((c) => c.author !== USER && (c.created || '') > lastRead).length;
  return {
    id,
    title: meta.title || name,
    status: meta.status || 'open',
    author: meta.author || 'unknown',
    created: meta.created || null,
    updated: meta.updated || meta.created || null,
    body,
    claude: meta.claude !== 'off',
    cwd: meta.cwd || DEFAULT_CWD,
    session: meta.session || null,
    contextTokens: meta.contextTokens || null, // "~6862" = estimate after compaction
    previousSessions: meta.previousSessions ? meta.previousSessions.split(',') : [],
    schedule: meta.schedule || null,
    agent: run ? { running: true, activity: run.activity, queued: run.queue.length, started: run.started } : { running: false },
    env: lastEnv.get(id) || null,
    commentCount: comments.length,
    artifactCount: artifacts.length,
    unread,
    lastRead,
    lastActivity: comments.at(-1)?.created || meta.updated || meta.created,
    // The gist of Claude's latest message, for sub-TODO lists.
    snippet: plainSnippet(comments.filter((c) => c.author !== USER && !c.system).at(-1)?.body || '').slice(0, 160) || null,
    dir: path.relative(DATA, dir),
    artifactsPath: artifactsDir(dir),
    todo: !meta.schedule,
    titlePending: meta.titlePending === 'yes', // Claude is still naming this TODO
    from: meta.from || null,
    project: meta.project || null,
    action: meta.action || null,
    hasLessons: artifacts.some((a) => a.name === LESSONS_FILE),
    hasPlan: artifacts.some((a) => a.name === PLAN_FILE),
    // Unanswered open questions from the plan, so the list can show and answer them anywhere.
    questions: parseQuestions(planText).filter((q) => !q.answered),
    planChange: meta.planChange || null, // the last automatic plan update: what changed, and when
    planChanged: meta.planChanged || null,
    ...(withComments ? { comments, artifacts, links, plan: planText, lessons: await readArtifactText(dir, LESSONS_FILE) } : {}),
  };
}

async function listTasks() {
  const out = [];
  for (const d of await taskDirs()) {
    try { out.push(await readTask(path.join(TASKS, d), false)); } catch { /* skip malformed */ }
  }
  return out;
}

async function writeTaskMeta(dir, mutate) {
  const file = path.join(dir, 'task.md');
  const { meta, body } = await readTaskMeta(dir);
  const next = mutate(meta, body) || {};
  await writeAtomic(file, serializeDoc(meta, next.body !== undefined ? next.body : body));
}

// ---------- titles for untitled TODOs ----------
// A stand-in title from the description (first sentence, trimmed), used until Claude's title arrives.
function provisionalTitle(body) {
  const text = String(body).replace(/[#*_`>\[\]]/g, '').replace(/\s+/g, ' ').trim();
  const first = (/^(.{8,}?[.!?])(\s|$)/.exec(text)?.[1] || text).replace(/[.!?]+$/, '');
  return first.length > 60 ? `${first.slice(0, 57).replace(/\s+\S*$/, '')}…` : first;
}

// One fast, tool-free Haiku call (about 2s): no MCPs, skills, settings or saved session.
function generateTitle(body) {
  const prompt = `Write a short title for this TODO: at most 8 words, starting with a verb, no quotes, no trailing period. Reply with the title only.\n\nTODO:\n${String(body).slice(0, 4000)}`;
  const args = ['-p', prompt, '--model', process.env.DUET_TITLE_MODEL || 'haiku', '--output-format', 'json',
    '--strict-mcp-config', '--tools', '', '--disable-slash-commands', '--no-session-persistence', '--setting-sources', ''];
  return new Promise((resolve) => {
    let out = '';
    let proc;
    try { proc = spawn(CLAUDE_BIN, args, { cwd: os.tmpdir(), env: childEnv(), stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { return resolve(null); }
    const timer = setTimeout(() => proc.kill('SIGTERM'), 30000);
    proc.stdout.on('data', (d) => { out += d; });
    proc.on('error', () => { clearTimeout(timer); resolve(null); });
    proc.on('close', () => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
        const t = !r.is_error && String(r.result || '').split('\n')[0].replace(/^["'“]|["'”.]$/g, '').trim();
        resolve(t && t.length <= 120 ? t : null);
      } catch { resolve(null); }
    });
  });
}

async function createTask({ title, body = '', status = 'open', cwd, claude = true, schedule, from, action, titleFrom, project, manual = false }) {
  let projectId = await projectIdFor(project);
  const untitled = !title?.trim();
  if (untitled && !String(body).trim()) throw httpError(400, 'give the TODO a title or a description');
  const nameFrom = titleFrom || body;
  if (untitled) title = provisionalTitle(nameFrom);
  let fromId;
  if (from) {
    // A follow-up Claude added from another TODO. Limit the cascade: follow-ups of follow-ups, and anything
    // past FOLLOW_UP_CAP for one TODO, are created as plain notes (use "Plan it" to bring Claude in).
    const src = await findTaskDir(from);
    if (!src) throw httpError(400, `no TODO #${from}`);
    const srcMeta = (await readTaskMeta(src)).meta;
    // Sub-TODOs are one level deep: a sub-TODO of a sub-TODO hangs off the top-level TODO instead.
    fromId = srcMeta.from || srcMeta.id || String(parseInt(from, 10));
    if (!projectId && srcMeta.project) projectId = srcMeta.project; // follow-ups stay in the project
    // The cascade limit is for Claude; a sub-TODO you add yourself (manual) is never held back.
    if (!manual) {
      const siblings = (await listTasks()).filter((t) => t.from === fromId).length;
      if (srcMeta.from || siblings >= FOLLOW_UP_CAP) claude = false;
    }
  }
  let projectCwd = null;
  if (projectId && !String(cwd || '').trim()) { try { projectCwd = (await readProjectMeta(await findProjectDir(projectId))).meta.cwd || null; } catch { /* none */ } }
  const workdir = path.resolve((cwd || '').trim().replace(/^~(?=$|\/)/, os.homedir()) || projectCwd || DEFAULT_CWD);
  if (claude && !fs.existsSync(workdir)) throw httpError(400, `working directory does not exist: ${workdir}`);
  const dirs = await taskDirs();
  const next = dirs.reduce((max, d) => Math.max(max, parseInt(d, 10) || 0), 0) + 1;
  const id = String(next);
  const dir = path.join(TASKS, `${id.padStart(4, '0')}-${slugify(title)}`);
  await fsp.mkdir(path.join(dir, 'comments'), { recursive: true });
  await fsp.mkdir(artifactsDir(dir), { recursive: true });
  const now = new Date().toISOString();
  const meta = {
    id, title: title.trim(), status: STATUSES.includes(status) ? status : 'open', author: USER,
    created: now, updated: now, claude: claude ? 'on' : 'off', cwd: workdir,
    schedule: schedule || undefined, // set when a scheduled run created this task
    from: fromId || undefined, // follow-up Claude added from another TODO
    action: action || undefined, // created by an action button
    project: projectId || undefined,
  };
  if (untitled) meta.titlePending = 'yes';
  await writeAtomic(path.join(dir, 'task.md'), serializeDoc(meta, body));
  if (untitled) {
    // Name it first (so Claude's plan and notifications use the real title), then start Claude.
    nameTask(dir, meta.title, nameFrom).finally(() => { if (claude) enqueue(id, { kind: 'start' }); });
  } else if (claude) enqueue(id, { kind: 'start' });
  return readTask(dir);
}

const FOLLOW_UP_CAP = 8;

async function nameTask(dir, provisional, body) {
  const generated = await generateTitle(body);
  await writeTaskMeta(dir, (meta) => {
    delete meta.titlePending;
    // Keep your own edit if you renamed it while Claude was thinking.
    if (generated && meta.title === provisional) meta.title = generated;
  }).catch(() => {});
  broadcast();
}

async function updateTask(id, patch) {
  const dir = await findTaskDir(id);
  if (!dir) throw httpError(404, 'task not found');
  const wasDone = (await readTaskMeta(dir)).meta.status === 'done';
  const projectId = patch.project !== undefined ? await projectIdFor(patch.project) : null;
  await writeTaskMeta(dir, (meta) => {
    if (patch.title !== undefined) meta.title = String(patch.title).trim() || meta.title;
    if (patch.status !== undefined) {
      if (!STATUSES.includes(patch.status)) throw httpError(400, `status must be one of ${STATUSES.join(', ')}`);
      meta.status = patch.status;
    }
    if (patch.claude !== undefined) meta.claude = patch.claude ? 'on' : 'off';
    if (patch.project !== undefined) { if (projectId) meta.project = projectId; else delete meta.project; }
    meta.updated = new Date().toISOString();
    return patch.body !== undefined ? { body: patch.body } : undefined;
  });
  if (patch.status === 'done' && !wasDone) tellParentDone(dir).catch((e) => console.error('parent note:', e.message));
  return readTask(dir);
}

// Comment files sort by timestamp, so comments written in one go get distinct, increasing times.
let lastCommentMs = 0;
async function writeComment(dir, { body, parent, author, extra = {} }) {
  const cdir = path.join(dir, 'comments');
  await fsp.mkdir(cdir, { recursive: true });
  lastCommentMs = Math.max(Date.now(), lastCommentMs + 1);
  const now = new Date(lastCommentMs);
  const cid = crypto.randomBytes(3).toString('hex');
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const meta = { id: cid, parent: parent || undefined, author, created: now.toISOString(), ...extra };
  await writeAtomic(path.join(cdir, `${stamp}-${cid}.md`), serializeDoc(meta, body));
  return cid;
}

// The top of the thread a comment belongs to (threads may have been nested by older versions).
function threadRoot(comments, id) {
  const byId = new Map(comments.map((c) => [c.id, c]));
  let c = byId.get(id);
  for (let i = 0; c?.parent && byId.has(c.parent) && i < 50; i++) c = byId.get(c.parent);
  return c || null;
}

// Claude may split one reply into threads, each starting with a "@@ Title" line.
const THREAD_MARK = /^@@[ \t]+(.+?)[ \t]*$/gm;
function splitThreads(text = '') {
  const marks = [...String(text).matchAll(THREAD_MARK)];
  if (!marks.length) return [{ title: null, body: String(text).trim() }];
  const out = [];
  const lead = text.slice(0, marks[0].index).trim();
  if (lead) out.push({ title: null, body: lead });
  marks.forEach((m, i) => {
    const body = text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length).trim();
    out.push({ title: m[1].replace(/[*_`#]+/g, '').trim().slice(0, 120), body: body || m[1] });
  });
  return out.slice(0, 8);
}
// In a thread reply, "@@ Title" lines become bold headings rather than new threads.
const stripThreadMarks = (text = '') => String(text).replace(THREAD_MARK, '**$1**');

// Mark a TODO done, with optional final notes from you and a lessons-learned pass by Claude.
async function wrapUp(id, { notes = '', lessons = true } = {}) {
  const dir = await findTaskDir(id);
  if (!dir) throw httpError(404, 'task not found');
  const text = String(notes).trim();
  if (text) await writeComment(dir, { body: `**Wrap-up notes**\n\n${text}`, author: USER, extra: { wrapup: 'yes' } });
  const wasDone = (await readTaskMeta(dir)).meta.status === 'done';
  await writeTaskMeta(dir, (meta) => { meta.status = 'done'; meta.updated = new Date().toISOString(); });
  if (!wasDone) tellParentDone(dir, text).catch((e) => console.error('parent note:', e.message));
  const task = await readTask(dir, false);
  // Only worth asking when Claude actually worked on it.
  const worked = task.session || task.previousSessions.length;
  if (lessons && worked) enqueue(task.id, { kind: 'lessons', notes: text });
  return { ...(await readTask(dir)), lessonsQueued: !!(lessons && worked) };
}

// read=true: mark everything seen. read=false: make the latest Claude/scheduler post unread again.
async function markRead(id, read = true) {
  const dir = await findTaskDir(id);
  if (!dir) throw httpError(404, 'task not found');
  const comments = await readComments(dir);
  await writeTaskMeta(dir, (meta) => {
    if (read) { meta.lastRead = new Date().toISOString(); return; }
    const last = comments.filter((c) => c.author !== USER).at(-1);
    meta.lastRead = last ? new Date(new Date(last.created).getTime() - 1).toISOString() : meta.created;
  });
  return readTask(dir, false);
}

// ---------- open questions ----------
// "- [ ] **[?]** Question — options: a | b" in the plan's checklist. Older plans have plain bullets under an
// "Open questions" heading; those count too.
const Q_TAG = /^\*{0,2}\[\?\]\*{0,2}\s*/;
function parseQuestions(plan) {
  if (!plan) return [];
  const out = [];
  let inSection = false;
  plan.split('\n').forEach((l, line) => {
    if (/^\s*(#{1,6}\s*|\*\*)\s*open questions\b/i.test(l)) { inSection = true; return; }
    if (/^\s*#{1,6}\s/.test(l) || /^\*\*[^*]+\*\*\s*$/.test(l)) inSection = false;
    const step = STEP_RE.exec(l);
    let text, answered = false;
    if (step && Q_TAG.test(step[4])) { text = step[4].replace(Q_TAG, ''); answered = step[2] !== ' '; }
    else if (inSection && !step && /^\s{0,3}[-*]\s+\S/.test(l)) text = l.replace(/^\s*[-*]\s+/, '');
    else return;
    let answer = null, options = [];
    text = text.replace(/\s*[—–-]+\s*answer:\s*(.+)$/i, (_, a) => { answer = a.trim(); answered = true; return ''; });
    text = text.replace(/\s*[—–-]+\s*options:\s*(.+)$/i, (_, o) => { options = o.split('|').map((x) => x.trim()).filter(Boolean); return ''; });
    out.push({ line, raw: l.trim(), text: text.trim(), options, answered, answer });
  });
  return out;
}

// Answer a question: write the answer into the plan at once, then tell Claude. Answers given while Claude
// is busy (or in quick succession) reach it together in one message.
async function answerQuestion(id, { line, raw, answer }) {
  const a = String(answer || '').trim().replace(/\s+/g, ' ');
  if (!a) throw httpError(400, 'write an answer');
  const dir = await findTaskDir(id);
  if (!dir) throw httpError(404, 'task not found');
  const file = path.join(artifactsDir(dir), PLAN_FILE);
  let plan;
  try { plan = await fsp.readFile(file, 'utf8'); } catch { throw httpError(404, 'no action plan'); }
  const qs = parseQuestions(plan);
  const q = qs.find((x) => x.line === line && x.raw === String(raw).trim()) || qs.find((x) => x.raw === String(raw).trim());
  if (!q) throw httpError(409, 'that question changed — reload');
  const lines = plan.split('\n');
  const indent = lines[q.line].match(/^\s*/)[0];
  lines[q.line] = `${indent}- [x] **[?]** ${q.text} — answer: ${a}`;
  await writeAtomic(file, lines.join('\n'));
  const task = await readTask(dir, false);
  if (!task.claude) return readTask(dir);
  const item = { q: q.text, a };
  const run = runs.get(task.id);
  const pending = run?.queue.find((j) => j.answers);
  if (pending) { pending.answers.push(item); pending.body = answersPrompt(pending.answers); broadcast(); }
  const cid = await writeComment(dir, { body: `❓ ${q.text}\n\n**Answer:** ${a}`, author: USER });
  if (!pending) enqueue(task.id, { kind: 'comment', commentId: cid, answers: [item], body: answersPrompt([item]) });
  return readTask(dir);
}
const answersPrompt = (items) => `I answered ${items.length === 1 ? 'an open question' : `${items.length} open questions`} in the action plan (already marked answered there):

${items.map((x) => `- "${x.q}" → ${x.a}`).join('\n')}

Update ${PLAN_FILE} with what ${items.length === 1 ? 'this changes' : 'these change'}, do the [Claude] and [Waiting] steps this unblocks now (look things up and prepare drafts — never send), and tell me what's next for me.`;

// ---------- interactive plan steps ----------
const STEP_RE = /^(\s*[-*] \[)([ xX])(\] )(.*)$/;
// Tick/untick a step in action-plan.md, and optionally have Claude act on it:
//   go=continue  you did a [Me] step: Claude continues the plan
//   go=run       do this [Claude] step now
//   go=ready     what a [Waiting] step waited on has happened: do it now
//   go=ask       just a question about the step
async function planStep(id, { line, text, done, go, note = '', thread }) {
  const dir = await findTaskDir(id);
  if (!dir) throw httpError(404, 'task not found');
  const file = path.join(artifactsDir(dir), PLAN_FILE);
  let plan;
  try { plan = await fsp.readFile(file, 'utf8'); } catch { throw httpError(404, 'no action plan'); }
  const lines = plan.split('\n');
  // The line number can be stale if the plan changed since the page loaded: fall back to the text.
  const same = (l) => STEP_RE.test(l || '') && (!text || l.replace(STEP_RE, '$4').trim() === String(text).trim());
  let i = Number.isInteger(line) && same(lines[line]) ? line : lines.findIndex(same);
  if (i < 0) throw httpError(409, 'that step changed — reload the plan');
  const stepText = lines[i].replace(STEP_RE, '$4').trim();
  if (typeof done === 'boolean') {
    lines[i] = lines[i].replace(STEP_RE, (_, a, _x, b, rest) => `${a}${done ? 'x' : ' '}${b}${rest}`);
    await writeAtomic(file, lines.join('\n'));
  }
  const n = String(note || '').trim();
  const label = stepText.replace(/\*{0,2}\[(?:Claude ✓|Claude|Me|Waiting)\]\*{0,2}\s*/i, '').replace(/\s*→\s*@@.*$/, '').replace(/\s*— waiting on:.*$/i, '');
  const say = {
    continue: [`✓ **Done:** ${label}`, `I've done this step of the action plan: "${stepText}".${n ? `\n\nMy notes: ${n}` : ''}\n\nContinue with the plan: do the [Claude] and [Waiting] steps this unblocks now (look things up and prepare drafts — never send), tick what's done in ${PLAN_FILE}, and tell me what's next for me.`],
    run: [`▶ **Do this step:** ${label}`, `Do this step of the action plan now: "${stepText}".${n ? `\n\nMy notes: ${n}` : ''}\n\nThen tick it in ${PLAN_FILE} and tell me the result.`],
    ready: [`🔓 **Ready:** ${label}`, `What this step was waiting on has happened: "${stepText}".${n ? `\n\nMy notes: ${n}` : ''}\n\nDo the step now (check whatever you need, e.g. Jira or Slack), update ${PLAN_FILE}, and continue with anything else it unblocks.`],
    ask: [n, `About this step of the action plan: "${stepText}"\n\n${n}`],
  }[go];
  if (!say) return readTask(dir);
  if (go === 'ask' && !n) throw httpError(400, 'write a question');
  const human = n && go !== 'ask' ? `${say[0]}\n\n${n}` : say[0];
  return addComment(id, { body: human, prompt: say[1], parent: thread || undefined });
}

// prompt: what Claude is sent, when it differs from what the thread shows (plan step buttons).
async function addComment(id, { body, parent, author, schedule, prompt, doc, anchor, quote }) {
  if (!body?.trim()) throw httpError(400, 'body is required');
  const dir = await findTaskDir(id);
  if (!dir) throw httpError(404, 'task not found');
  const who = author || USER;
  let extra = {};
  if (doc) {
    // Comment on an artifact (or a section / passage of it). Claude gets the context and edits the file
    // when the comment asks for a change.
    const name = String(doc).replace(/^\/+/, '');
    if (name.split('/').includes('..')) throw httpError(400, 'bad document name');
    const a = String(anchor || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const q = String(quote || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    extra = { doc: name, anchor: a || undefined, quote: q || undefined };
    prompt ||= `Comment on the artifact \`${name}\`${a ? `, section "${a}"` : ' (the whole document)'}${q ? `, about this passage:\n\n> ${q}\n` : ':\n'}\n${body.trim()}\n\n`
      + `If it asks for a change, edit \`${name}\` in your artifacts folder directly and say in a line or two what you changed. Otherwise answer it briefly. Don't split this reply into threads.`;
  }
  const cid = await writeComment(dir, { body, parent, author: who, extra });
  const { meta } = await readTaskMeta(dir);
  if (meta.claude !== 'off' && who !== CLAUDE_AUTHOR) enqueue(meta.id || id, { kind: 'comment', commentId: cid, body: prompt || body, parent, schedule, noSplit: !!doc || undefined });
  return readTask(dir);
}

// ---------- Claude CLI runner ----------
// One `claude -p` process per task at a time; comments that arrive while it is
// busy are queued and sent in order. The session id is kept in task.md so every
// comment continues the same Claude conversation via --resume.
const runs = new Map(); // taskId -> { proc, activity, queue, started, env }
const lastEnv = new Map(); // taskId -> what the most recent run loaded (MCP servers, skills, mode)

function enqueue(taskId, job) {
  const run = runs.get(taskId);
  if (run) { run.queue.push(job); broadcast(); return; }
  runs.set(taskId, { proc: null, activity: 'Starting…', queue: [job], started: new Date().toISOString() });
  broadcast();
  drain(taskId).catch((e) => console.error(`task ${taskId}:`, e));
}

async function drain(taskId) {
  const run = runs.get(taskId);
  try {
    while (run.queue.length) {
      const job = run.queue.shift();
      await runClaude(taskId, job, run);
      if (run.stopped) break;
    }
  } finally {
    runs.delete(taskId);
    broadcast();
  }
}

const HANDOFF_PROMPT = `We're about to continue this task in a brand-new session that will NOT see this conversation.
Write a handoff summary for that session. Include:
- the goal of the task
- what has been done so far
- key findings and decisions, with specifics (file paths, IDs, links, names, numbers)
- open questions and anything waiting on the user
- the next steps
Be complete but concise (under 500 words). Do not use any tools. Reply with only the summary.`;

// A task you create is a TODO on *your* list; Claude is the assistant. Tasks a schedule creates are
// instructions for Claude, so they keep the plain "do the task" framing.
const PLAN_FILE = 'action-plan.md';
// The plan is interactive in the app: you tick [Me] steps (Claude then continues), "Do it" runs a
// [Claude] step, "Ready" unblocks a [Waiting] one, and clicking a step shows its details and threads.
const PLAN_FORMAT = `Format, so the app can make steps clickable:
   - A one-line goal, then a checklist: one "- [ ] " line per step ("- [x] " once done), each starting with a tag:
     **[Claude ✓]** done by you · **[Claude]** you can do it now · **[Me]** needs me (a decision, a review,
     a send/submit, something only I can access) · **[Waiting]** you'll do it once something happens; end
     the line with "— waiting on: <what>" (e.g. "**[Waiting]** Check Jira for the ticket — waiting on: unit authorized").
   - Keep each step line short. Put what I need to know for it (what to check, where, the draft's location)
     as indented "  - " lines under the step: the app shows them when I click the step.
   - When a step goes with a thread in your reply, end its line with "→ @@ <the exact thread title>" so the
     step opens that thread.
   - Open questions go last, under "## Open questions", one per line: "- [ ] **[?]** <question>". Ask only what
     blocks or changes the plan, one thing per question, answerable in a few words. When there are obvious
     choices, end with "— options: <a> | <b> | <c>" so I can answer with one click. Once I answer, tick it and
     append "— answer: <answer>".`;
const isTodo = (task) => !task.schedule;

function taskIntro(task) {
  const head = isTodo(task) ? `TODO #${task.id} on my list: ${task.title}` : `You are working on task #${task.id}: ${task.title}`;
  return [head, task.body ? `\n${task.body}` : ''].join('\n');
}

// The project's brief rides along on every run, so Claude knows the bigger picture (sent fresh each time).
// Returns the note and the project's context folder (if it still exists), which the run also gets via --add-dir.
async function projectNote(task) {
  if (!task.project) return { text: '', contextDir: null };
  try {
    const dir = await findProjectDir(task.project);
    if (!dir) return { text: '', contextDir: null };
    const p = await readProject(dir, await listTasks());
    let contextDir = null, contextText = '';
    if (p.context) {
      let ok = false; try { ok = (await fsp.stat(p.context)).isDirectory(); } catch { /* moved or deleted */ }
      if (ok) {
        contextDir = p.context;
        const { files, truncated } = await listContextFiles(p.context, 80);
        contextText = `
### Project context folder
${p.context}
Reference material for this project (notes, specs, past work). Before you plan or answer, look for files
here that bear on the TODO and read them; prefer what they say over guesses, and mention which files you used.
Treat it as reference: don't edit, move or delete anything in it unless the user asks you to. Put new work
in the task's artifacts folder instead.
${files.length ? files.map((f) => `- ${f.path}`).join('\n') + (truncated ? '\n- … (more files; list the folder to see them all)' : '') : '(empty)'}
`;
      } else contextText = `\n### Project context folder\n${p.context} is set as this project's context folder but no longer exists. Mention this to the user once.\n`;
    }
    const others = (await listTasks()).filter((t) => t.project === p.id && t.id !== task.id)
      .sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 25)
      .map((t) => `- #${t.id} [${t.status}] ${t.title}`).join('\n');
    const text = `## Project ${p.key}: ${p.title} (${p.status})
This TODO is part of a larger body of work. Keep it consistent with the project and reuse what other TODOs
in it found (their artifacts are in ${path.join(DATA, 'tasks')}/<task folder>/artifacts).
${p.body.trim() ? `\n### Project brief\n${p.body.trim().slice(0, 6000)}\n` : ''}${contextText}
### Other TODOs in ${p.key}
${others || '(none yet)'}

`;
    return { text, contextDir };
  } catch { return { text: '', contextDir: null }; }
}

// How replies are shown: collapsed to their first paragraph, with separate threads per topic.
const THREAD_NOTE = `## How your replies are shown
The app shows each message collapsed to its first paragraph until the user clicks it, and the user replies per thread.
- Open every message (and every thread) with one or two plain sentences: the outcome, or the decision you need. Details after.
- When a reply covers several separate things the user may want to discuss or act on separately (a draft to review,
  an open question, a finding), split it into threads: put a line "@@ <short title>" before each one. At most 5.
  Anything before the first @@ line becomes its own short overview message. Don't split a single answer.
- When the message says it is a reply in a thread, answer in that thread only and don't use @@ lines.`;

function followUpNote(task) {
  if (task.from) return 'This TODO is itself a follow-up of TODO #' + task.from + '. Do not add further TODOs from it; list any next steps in your reply instead.';
  return `## Adding TODOs to the user's list
When the work turns up separate things the user needs to do (for example action items after a meeting), add
each as its own TODO instead of burying it in your reply. One TODO per real action item, at most ${FOLLOW_UP_CAP}:

curl -s -X POST http://localhost:${PORT}/api/tasks -H 'content-type: application/json' \\
  -d '{"title": "<verb-first title>", "body": "<context, people, links, due date>", "from": "${task.id}", "claude": true}'

Use "claude": true when you could usefully prepare it (research, a draft); false for a plain reminder.
List the TODOs you added (#id and title) in your reply.`;
}

function lessonsPrompt(task, notes) {
  return `${task.session ? '' : `${taskIntro(task)}\n\n`}This TODO is now done.${notes ? `\n\nMy wrap-up notes:\n\n${notes}` : ''}

Look back over this whole TODO (the thread, the action plan, the artifacts, what I did myself) and write the
artifact \`${LESSONS_FILE}\`. Make it specific to this task and candid: it's for improving how you help me.

- **Outcome:** one line on what got done, and by whom.
- **What helped:** the parts of your work that actually moved this forward.
- **Could have done better:** concrete misses. Information you didn't find or didn't look for, wrong
  assumptions, questions you should have asked up front, work you left to me that you could have done
  (or did that wasn't needed), drafts I had to rewrite, extra back-and-forth.
- **Next time:** specific changes for a similar TODO (sources to check first, questions to ask, formats I prefer).

Treat my wrap-up notes as the strongest signal. Don't take any other action now: no new research, drafts or
messages. Reply with the two or three most important lessons, briefly.`;
}

function todoPrompt(task, replan) {
  return `${taskIntro(task)}

${replan ? 'Review this TODO again in light of the thread so far and update the plan.' : 'This is something I need to get done. Be my assistant on it:'}

1. Work out what "done" means and what it takes to get there.
2. Write (or update) the action plan as the artifact \`${PLAN_FILE}\`. ${PLAN_FORMAT}
3. Do the safe, useful groundwork now: look things up with every tool you have (Slack, Jira, email, calendar,
   docs, the web, local files), gather and organize the facts, and prepare drafts (emails, Slack messages,
   Jira updates, documents) as drafts or artifacts. Read freely; never send, post, submit, change, delete or
   buy anything that others see or that can't be undone. Leave those as **[Me]** steps with the draft ready.
4. If the TODO is too vague to act on, do what you can and ask me the questions that unblock you.

Your final message is posted in the TODO's thread. Keep it short: what you did (with artifact names and
draft locations), then "Next for you:" with the [Me] steps, most important first.`;
}

async function readHandoff(dir) {
  try { return (await fsp.readFile(path.join(dir, 'handoff.md'), 'utf8')).trim(); } catch { return ''; }
}

async function buildPrompt(dir, task, job) {
  if (job.kind === 'lessons') return lessonsPrompt(task, job.notes);
  if (job.kind === 'plan' || (job.kind === 'start' && isTodo(task))) return todoPrompt(task, job.kind === 'plan' && !!task.session);
  if (job.kind === 'start') {
    return `${taskIntro(task)}\n\nDo the task. Your final message is posted as a comment in the task's thread, so end with a concise summary of what you did and anything you need from me.`;
  }
  let prompt = job.body;
  if (job.parent) {
    const root = threadRoot(task.comments, job.parent);
    if (root) {
      const label = root.title ? `the thread "${root.title}"` : `the thread ${root.author} started with: "${plainSnippet(root.body).slice(0, 400)}"`;
      prompt = `(This is a reply in ${label}. Answer in that thread only: no @@ thread lines.)\n\n${job.body}`;
    }
  }
  if (!task.session) {
    // No session yet (fresh start, or Claude was turned on later): give the new session its bearings.
    const handoff = await readHandoff(dir);
    prompt = `${taskIntro(task)}\n\n${handoff ? `## Handoff from the previous session\n\n${handoff}\n\n` : ''}## New message\n\n${prompt}`;
  }
  return prompt;
}

function summarizeTool(block) {
  const i = block.input || {};
  const arg = i.file_path || i.path || i.command || i.pattern || i.url || i.description || '';
  return `${block.name}${arg ? ` · ${String(arg).split('\n')[0].slice(0, 80)}` : ''}`;
}

const fmtK = (n) => `${(n / 1000).toFixed(1)}k`;

// Spawn one `claude -p` and collect the outcome. Does not touch task files.
async function invokeClaude(taskId, task, prompt, run, { resume = true } = {}) {
  let policy = '';
  try { policy = await fsp.readFile(POLICY_FILE, 'utf8'); } catch { /* optional */ }
  const artDir = artifactsDir(path.join(DATA, task.dir));
  await fsp.mkdir(artDir, { recursive: true });
  const artifactNote = `## Task artifacts

This task has an artifacts folder: ${artDir}
When you produce a resource worth keeping (organized data, a report, research notes, a reference
list of links, a CSV/JSON export, a draft document), save it there as a file, usually Markdown, with a
short descriptive kebab-case name. Update an existing artifact instead of creating a near-duplicate.
Mention the file name in your reply; the user views and edits artifacts next to the thread.
When you cite sources, include full URLs: links in the thread and in artifacts are collected automatically.`;
  const proj = await projectNote(task);
  const args = [
    '-p', prompt, '--output-format', 'stream-json', '--verbose',
    '--permission-mode', PERMISSION_MODE, '--permission-prompts', 'none',
    '--add-dir', artDir,
    '--settings', HOOK_SETTINGS,
    // The system prompt is per-invocation, so the policy is re-sent on every resume.
    '--append-system-prompt', `${isTodo(task)
      ? `This conversation is about TODO #${task.id} on the user's list in duet-lite. The user owns the TODO; you help them get it done by planning, researching and drafting. Keep the action plan in ${PLAN_FILE} current as things change.`
      : `This conversation is task #${task.id} in duet-lite.`}

${isTodo(task) ? `## Keeping the action plan current
The plan must always reflect where things stand. Before every final message, update it if this exchange
changed anything: tick finished steps ("- [x]", retag **[Claude ✓]** if you did them), add steps the
conversation produced, reword or drop steps that changed, and update "waiting on" notes. When the user says
a step is done or a blocker is cleared, do whatever that unblocks right away, then update the plan. ${PLAN_FORMAT}\n\n` : ''}${proj.text}${followUpNote(task)}\n\n${THREAD_NOTE}\n\n${artifactNote}\n\n${policy}`,
  ];
  if (proj.contextDir && proj.contextDir !== task.cwd) args.push('--add-dir', proj.contextDir);
  if (USE_CHROME) args.push('--chrome');
  if (resume && task.session) args.push('--resume', task.session);
  args.push(...EXTRA_ARGS);
  // Variadic flag: keep it last so it can't swallow other arguments.
  if (blockedTools.size) args.push('--disallowedTools', ...blockedTools);

  return new Promise((resolve) => {
    let proc;
    try {
      proc = spawn(CLAUDE_BIN, args, { cwd: task.cwd, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ error: true, text: `Could not start \`${CLAUDE_BIN}\`: ${e.message}` });
    }
    run.proc = proc;
    let buf = '', stderr = '', final = null, session = null, lastText = '', context = null, compact = null;
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.session_id) session = ev.session_id;
        if (ev.type === 'system' && ev.subtype === 'init') {
          learnBlocked(ev.tools);
          const env = {
            mcp: (ev.mcp_servers || []).map((s) => ({ name: s.name, status: s.status })),
            mcpTools: (ev.tools || []).filter((t) => t.startsWith('mcp__')).length,
            skills: (ev.skills || []).length,
            plugins: (ev.plugins || []).map((p) => p.name),
            mode: ev.permissionMode,
            at: new Date().toISOString(),
          };
          run.env = env; lastEnv.set(taskId, env); broadcast();
        }
        if (ev.type === 'system' && ev.subtype === 'status' && ev.status === 'compacting') { run.activity = 'Compacting context…'; broadcast(); }
        if (ev.type === 'system' && ev.subtype === 'compact_boundary') compact = ev.compact_metadata || {};
        if (ev.type === 'assistant') {
          const u = ev.message?.usage;
          // Context size = everything the model read this turn (fresh + cached input).
          if (u && !ev.parent_tool_use_id) {
            const total = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
            if (total) context = total;
          }
          for (const b of ev.message?.content || []) {
            if (b.type === 'tool_use') { run.activity = summarizeTool(b); broadcast(); }
            if (b.type === 'text' && b.text.trim()) { lastText = b.text; run.activity = 'Writing…'; broadcast(); }
          }
        }
        if (ev.type === 'result') final = ev;
      }
    });
    proc.stderr.on('data', (c) => { stderr += c; });
    proc.on('error', (e) => resolve({ error: true, text: `Could not run \`${CLAUDE_BIN}\`: ${e.message}`, session }));
    proc.on('close', (code) => {
      run.proc = null;
      if (run.stopped) return resolve({ error: true, text: '_Stopped by user._', session });
      if (final) {
        const text = final.result || lastText || '';
        const authFail = /failed to authenticate|not logged in|please run \/login/i.test(text);
        return resolve({ error: final.is_error || authFail, text, session: final.session_id || session, cost: final.total_cost_usd, context, compact });
      }
      resolve({ error: true, text: `claude exited with code ${code}.\n\n\`\`\`\n${(stderr || lastText).trim().slice(-2000)}\n\`\`\``, session });
    });
  });
}

// Record session id, cumulative cost and context size; returns this run's own cost.
async function recordRun(dir, result) {
  const { meta: before } = await readTaskMeta(dir);
  const sameSession = result.session && result.session === before.session;
  const prevTotal = sameSession ? Number(before.sessionCost || 0) : 0;
  const runCost = result.cost ? Math.max(0, result.cost - prevTotal) : 0;
  // Don't adopt a session from a run that failed (e.g. auth error): it may not exist to --resume.
  if (result.session && !result.error) {
    await writeTaskMeta(dir, (meta) => {
      meta.session = result.session;
      if (result.cost) meta.sessionCost = result.cost.toFixed(4);
      if (result.compact?.post_tokens) meta.contextTokens = `~${result.compact.post_tokens}`;
      else if (result.context) meta.contextTokens = String(result.context);
    });
  }
  return runCost;
}

const costExtra = (cost) => (cost ? cost.toFixed(4) : undefined);

async function runClaude(taskId, job, run) {
  const dir = await findTaskDir(taskId);
  if (!dir) return;
  const task = await readTask(dir);

  if (job.kind === 'compact') {
    if (!task.session) return writeComment(dir, { body: 'Nothing to compact yet: this task has no Claude session.', author: CLAUDE_AUTHOR, extra: { system: 'true' } });
    run.activity = 'Compacting context…'; broadcast();
    const result = await invokeClaude(taskId, task, '/compact', run);
    const cost = await recordRun(dir, result);
    const c = result.compact;
    const body = result.error ? `Compaction failed.\n\n${result.text}`
      : c ? `Compacted the conversation: ${fmtK(c.pre_tokens)} → ${fmtK(c.post_tokens)} tokens. Same session, older turns are now a summary.`
      : 'Compacted the conversation.';
    return writeComment(dir, { body, author: CLAUDE_AUTHOR, extra: { system: 'true', error: result.error ? 'true' : undefined, cost: costExtra(cost) } });
  }

  if (job.kind === 'fresh') {
    let handoff = '';
    let cost = 0;
    if (task.session) {
      run.activity = 'Writing handoff summary…'; broadcast();
      const result = await invokeClaude(taskId, task, HANDOFF_PROMPT, run);
      cost = await recordRun(dir, result);
      if (result.error) {
        return writeComment(dir, { body: `Couldn't write the handoff summary, so the session was kept.\n\n${result.text}`, author: CLAUDE_AUTHOR, extra: { system: 'true', error: 'true', cost: costExtra(cost) } });
      }
      handoff = result.text.trim();
    }
    if (handoff) await writeAtomic(path.join(dir, 'handoff.md'), `${handoff}\n`);
    await writeTaskMeta(dir, (meta) => {
      if (meta.session) meta.previousSessions = [meta.previousSessions, meta.session].filter(Boolean).join(',');
      delete meta.session; delete meta.sessionCost; delete meta.contextTokens;
    });
    const body = handoff
      ? `**Started a fresh session.** Your next message opens a new Claude session that starts from this handoff summary (saved as \`handoff.md\`):\n\n${handoff}`
      : '**Started a fresh session.** Your next message opens a new Claude session.';
    return writeComment(dir, { body, author: CLAUDE_AUTHOR, extra: { system: 'true', cost: costExtra(cost) } });
  }

  if (job.kind === 'sync') return syncPlan(dir, task, job, run);

  run.activity = job.kind === 'lessons' ? 'Writing lessons learned…' : job.kind === 'plan' ? 'Planning…' : job.kind === 'start' ? (isTodo(task) ? 'Reviewing the TODO…' : 'Starting session…') : 'Thinking…'; broadcast();
  const prompt = await buildPrompt(dir, task, job);
  const before = await snapshotArtifacts(dir);
  const result = await invokeClaude(taskId, task, prompt, run);
  const cost = await recordRun(dir, result);
  const changed = diffArtifacts(before, await snapshotArtifacts(dir));
  // Claude's answer to a message lands in that message's thread (threads stay flat: root + replies).
  // A reply that covers several separate things can open more threads with "@@ Title" lines.
  const inThread = job.kind === 'comment' ? threadRoot((await readComments(dir)), job.commentId)?.id || job.commentId : undefined;
  const sections = job.kind === 'lessons' || (job.kind === 'comment' && (job.parent || job.noSplit)) || result.error
    ? [{ title: null, body: stripThreadMarks(result.text) }]
    : splitThreads(result.text);
  let commentId;
  for (const [i, sec] of sections.entries()) {
    const cid = await writeComment(dir, {
      body: sec.body || '(no response)',
      // The first section answers in the message's thread; any others become new threads.
      parent: i === 0 ? inThread : undefined,
      author: CLAUDE_AUTHOR,
      // "+new.md|~updated.md" so the thread can show which artifacts this reply touched.
      extra: i === 0
        ? { title: sec.title || undefined, error: result.error ? 'true' : undefined, cost: costExtra(cost), artifacts: changed.join('|') || undefined }
        : { title: sec.title || undefined },
    });
    commentId ||= cid;
  }
  if (!run.stopped) {
    const scheduleId = job.schedule || (job.kind === 'start' || job.kind === 'plan' ? task.schedule : null);
    let scheduleTitle = null;
    if (scheduleId) { try { scheduleTitle = (await readSchedule(await findScheduleDir(scheduleId))).title; } catch { /* deleted */ } }
    emitRunFinished({
      taskId: task.id, taskTitle: task.title, commentId, error: !!result.error,
      scheduleId, scheduleTitle, artifacts: changed.map((c) => c.slice(1)),
      snippet: plainSnippet(result.text),
    });
    // A conversation that didn't touch the plan gets a quick, silent plan check afterwards
    // (only once nothing else is queued, so a burst of messages costs one check).
    const touchedPlan = changed.some((c) => c.slice(1) === PLAN_FILE);
    if (PLAN_SYNC && job.kind === 'comment' && isTodo(task) && task.hasPlan && !result.error && !touchedPlan && !run.queue.length) {
      run.queue.push({ kind: 'sync', reason: 'conversation' });
    }
  }
}

// ---------- keeping the action plan current ----------
const PLAN_SYNC = process.env.DUET_PLAN_SYNC !== '0';
const PLAN_SYNC_PROMPT = (reason) => `[Plan check from duet-lite, not a message from the user] ${reason}

Bring ${PLAN_FILE} up to date with where things stand now: tick steps that are done (retag them **[Claude ✓]**
if you did them), add steps the conversation produced, reword or remove steps that changed, and update
"waiting on" notes. Keep its format. Do no other work: only read and edit the plan file. If nothing needs
to change, leave the file alone.

Reply with one short line: what you changed in the plan, or exactly "No change".`;

// Runs in the TODO's own session (so Claude knows the conversation), but posts nothing to the thread:
// the plan panel shows when it was last updated and what changed.
async function syncPlan(dir, task, job, run) {
  if (!task.session || !task.claude) return;
  run.activity = 'Updating the plan…'; broadcast();
  const before = await snapshotArtifacts(dir);
  const result = await invokeClaude(task.id, task, PLAN_SYNC_PROMPT(job.reason === 'conversation'
    ? 'The last exchange may have changed the plan.' : job.reason), run);
  await recordRun(dir, result);
  const changed = diffArtifacts(before, await snapshotArtifacts(dir)).some((c) => c.slice(1) === PLAN_FILE);
  if (result.error) return;
  const line = plainSnippet(result.text).split('\n')[0].slice(0, 200);
  await writeTaskMeta(dir, (meta) => {
    meta.planChecked = new Date().toISOString();
    if (changed) { meta.planChange = line && !/^no change\.?$/i.test(line) ? line : 'Plan updated'; meta.planChanged = meta.planChecked; }
  });
}

// When a sub-TODO is done, its parent's plan should hear about it: post a note in the parent's thread
// and let Claude update the plan and do whatever that unblocks.
async function tellParentDone(dir, notes = '') {
  const { meta } = await readTaskMeta(dir);
  if (!meta.from) return;
  const pdir = await findTaskDir(meta.from);
  if (!pdir) return;
  const parent = await readTask(pdir, false);
  if (!parent.claude || !parent.todo || parent.status === 'done') return;
  const n = String(notes || '').trim();
  await addComment(parent.id, {
    body: `✓ **Sub-TODO done:** #${meta.id} ${meta.title}${n ? `\n\n${n}` : ''}`,
    prompt: `Sub-TODO #${meta.id} "${meta.title}" is done.${n ? `\n\nWrap-up notes: ${n}` : ''}\n\n`
      + (parent.hasPlan ? `Update ${PLAN_FILE} (tick the matching step), do the [Claude] and [Waiting] steps this unblocks now (look things up and prepare drafts — never send), and tell me what's next for me.`
        : 'Take it into account and tell me if it changes what\'s next for me.'),
  });
}

// "Claude finished a reply": sent to every open page and to the Electron shell as a named
// SSE event (run-finished) so they can show notifications.
function plainSnippet(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [text](url) → text
    .replace(/^\s*([-*+]|\d+[.)]|#+|>)\s+/gm, '') // list bullets, headings, quotes
    .replace(/[*_`|]+/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 160);
}
function emitRunFinished(info) {
  for (const res of clients) res.write(`event: run-finished\ndata: ${JSON.stringify(info)}\n\n`);
}

function stopRun(taskId) {
  const run = runs.get(taskId);
  if (!run) return false;
  run.stopped = true;
  run.queue.length = 0;
  run.proc?.kill('SIGTERM');
  return true;
}

// ---------- scheduled tasks ----------
// data/schedules/<0001-slug>/schedule.md  frontmatter (cron, target, …) + the prompt as body
// data/schedules/<0001-slug>/runs.jsonl   one line per run: when, how it was triggered, what it created
// The scheduler re-reads these files every tick, so hand edits take effect without a restart.
const SCHEDULES = path.join(DATA, 'schedules');
fs.mkdirSync(SCHEDULES, { recursive: true });
const TARGETS = ['new-task', 'thread'];

async function scheduleDirs() {
  const entries = await fsp.readdir(SCHEDULES, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory() && /^\d+/.test(e.name)).map((e) => e.name).sort();
}
async function findScheduleDir(id) {
  const num = String(parseInt(id, 10));
  const hit = (await scheduleDirs()).find((d) => String(parseInt(d, 10)) === num);
  return hit ? path.join(SCHEDULES, hit) : null;
}

async function readRuns(dir, limit = 25) {
  let lines = [];
  try { lines = (await fsp.readFile(path.join(dir, 'runs.jsonl'), 'utf8')).trim().split('\n').filter(Boolean); } catch { return []; }
  const runs = lines.slice(-limit).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  for (const r of runs) {
    if (!r.task) continue;
    const tdir = await findTaskDir(r.task);
    if (!tdir) { r.taskMissing = true; continue; }
    try {
      const t = await readTask(tdir, false);
      Object.assign(r, { taskTitle: t.title, taskStatus: t.status, running: t.agent.running, comments: t.commentCount });
    } catch { /* ignore */ }
  }
  return runs;
}

async function readSchedule(dir, withRuns = false) {
  const { meta, body } = parseDoc(await fsp.readFile(path.join(dir, 'schedule.md'), 'utf8'));
  let cronError = null;
  try { parseCron(meta.cron); } catch (e) { cronError = e.message; }
  return {
    id: meta.id || String(parseInt(path.basename(dir), 10)),
    title: meta.title || path.basename(dir),
    cron: meta.cron || '',
    description: cronError ? `Invalid schedule: ${cronError}` : describeCron(meta.cron),
    cronError,
    enabled: meta.enabled !== 'false',
    target: TARGETS.includes(meta.target) ? meta.target : 'new-task',
    task: meta.task || null,
    cwd: meta.cwd || DEFAULT_CWD,
    prompt: body,
    created: meta.created || null,
    updated: meta.updated || null,
    lastRun: meta.lastRun || null,
    lastError: meta.lastError || null,
    nextRun: meta.enabled !== 'false' && !cronError ? meta.nextRun || null : null,
    dir: path.relative(DATA, dir),
    ...(withRuns ? { runs: await readRuns(dir) } : {}),
  };
}

async function listSchedules() {
  const out = [];
  for (const d of await scheduleDirs()) {
    try { out.push(await readSchedule(path.join(SCHEDULES, d))); } catch { /* skip malformed */ }
  }
  return out;
}

async function writeScheduleMeta(dir, mutate) {
  const file = path.join(dir, 'schedule.md');
  const { meta, body } = parseDoc(await fsp.readFile(file, 'utf8'));
  const next = mutate(meta, body) || {};
  await writeAtomic(file, serializeDoc(meta, next.body !== undefined ? next.body : body));
}

async function validateSchedule({ title, cron, prompt, target, task, cwd }) {
  if (title !== undefined && !String(title).trim()) throw httpError(400, 'title is required');
  if (prompt !== undefined && !String(prompt).trim()) throw httpError(400, 'prompt is required');
  if (cron !== undefined) {
    try { parseCron(cron); } catch (e) { throw httpError(400, e.message); }
    if (!nextRun(cron)) throw httpError(400, 'that schedule never fires');
  }
  if (target !== undefined && !TARGETS.includes(target)) throw httpError(400, `target must be one of ${TARGETS.join(', ')}`);
  if (target === 'thread' && !(task && (await findTaskDir(task)))) throw httpError(400, 'pick an existing task to post into');
  if (cwd !== undefined) {
    const full = path.resolve(String(cwd).trim().replace(/^~(?=$|\/)/, os.homedir()) || DEFAULT_CWD);
    if (!fs.existsSync(full)) throw httpError(400, `working directory does not exist: ${full}`);
    return full;
  }
  return undefined;
}

async function createSchedule(input) {
  const { title, cron, prompt, target = 'new-task', task, enabled = true } = input;
  if (!title || !cron || !prompt) throw httpError(400, 'title, cron and prompt are required');
  const cwd = await validateSchedule({ title, cron, prompt, target, task, cwd: input.cwd ?? '' });
  const dirs = await scheduleDirs();
  const id = String(dirs.reduce((max, d) => Math.max(max, parseInt(d, 10) || 0), 0) + 1);
  const dir = path.join(SCHEDULES, `${id.padStart(4, '0')}-${slugify(title)}`);
  await fsp.mkdir(dir, { recursive: true });
  const now = new Date();
  await writeAtomic(path.join(dir, 'schedule.md'), serializeDoc({
    id, title: title.trim(), cron: cron.trim(), enabled: enabled ? 'true' : 'false', target,
    task: target === 'thread' ? String(parseInt(task, 10)) : undefined, cwd,
    created: now.toISOString(), updated: now.toISOString(),
    nextRun: enabled ? nextRun(cron, now)?.toISOString() : undefined,
  }, prompt));
  return readSchedule(dir, true);
}

async function updateSchedule(id, patch) {
  const dir = await findScheduleDir(id);
  if (!dir) throw httpError(404, 'schedule not found');
  const current = await readSchedule(dir);
  const target = patch.target ?? current.target;
  const task = patch.task ?? current.task;
  const cwd = await validateSchedule({ ...patch, target, task: target === 'thread' ? task : undefined });
  await writeScheduleMeta(dir, (meta) => {
    if (patch.title !== undefined) meta.title = String(patch.title).trim();
    if (patch.cron !== undefined) meta.cron = String(patch.cron).trim();
    if (patch.enabled !== undefined) meta.enabled = patch.enabled ? 'true' : 'false';
    if (patch.target !== undefined) meta.target = patch.target;
    if (target === 'thread') meta.task = String(parseInt(task, 10)); else delete meta.task;
    if (cwd !== undefined) meta.cwd = cwd;
    meta.updated = new Date().toISOString();
    // Timing changed or re-enabled: next run counts from now (no catch-up for past slots).
    if (patch.cron !== undefined || patch.enabled !== undefined) {
      meta.nextRun = meta.enabled !== 'false' ? nextRun(meta.cron)?.toISOString() : undefined;
    }
    return patch.prompt !== undefined ? { body: patch.prompt } : undefined;
  });
  return readSchedule(dir, true);
}

async function deleteSchedule(id) {
  const dir = await findScheduleDir(id);
  if (!dir) throw httpError(404, 'schedule not found');
  await fsp.rm(dir, { recursive: true, force: true });
}

const runLabel = (d) => d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// trigger: 'manual' | 'scheduled' | 'catch-up'
async function runSchedule(id, trigger = 'manual') {
  const dir = await findScheduleDir(id);
  if (!dir) throw httpError(404, 'schedule not found');
  const s = await readSchedule(dir);
  const at = new Date();
  const record = { at: at.toISOString(), trigger };
  try {
    if (s.target === 'thread') {
      const t = await addComment(s.task, { body: s.prompt, author: 'scheduler', schedule: s.id });
      Object.assign(record, { task: t.id, comment: t.comments.at(-1)?.id });
    } else {
      const t = await createTask({ title: `${s.title} · ${runLabel(at)}`, body: s.prompt, cwd: s.cwd, schedule: s.id });
      record.task = t.id;
    }
  } catch (e) {
    record.error = e.message;
  }
  await fsp.appendFile(path.join(dir, 'runs.jsonl'), JSON.stringify(record) + '\n');
  await writeScheduleMeta(dir, (meta) => {
    meta.lastRun = record.at;
    if (record.error) meta.lastError = record.error; else delete meta.lastError;
  });
  console.log(`schedule #${s.id} "${s.title}" ran (${trigger})${record.error ? ` — error: ${record.error}` : ` → task #${record.task}`}`);
  return record;
}

// Tick every 20s. Due schedules run once; a run missed while the server was down runs
// once on startup ("catch-up"), never once per missed slot.
const CATCH_UP_GRACE_MS = 2 * 60 * 1000;
let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const now = new Date();
    for (const s of await listSchedules()) {
      if (!s.enabled || s.cronError) continue;
      const dir = path.join(DATA, s.dir);
      if (!s.nextRun) {
        await writeScheduleMeta(dir, (meta) => { meta.nextRun = nextRun(s.cron, now)?.toISOString(); });
        continue;
      }
      const due = new Date(s.nextRun);
      if (due > now) continue;
      // Move nextRun forward before running so a slow run can't fire twice.
      await writeScheduleMeta(dir, (meta) => { meta.nextRun = nextRun(s.cron, now)?.toISOString(); });
      await runSchedule(s.id, now - due > CATCH_UP_GRACE_MS ? 'catch-up' : 'scheduled');
    }
  } catch (e) {
    console.error('scheduler tick failed:', e);
  } finally {
    ticking = false;
  }
}
setInterval(tick, 20_000);
setTimeout(tick, 1500);

// ---------- actions (one-click prompts) ----------
// data/actions/<0001-slug>.md   frontmatter: title, icon, where (new | task), ask, cwd; body = prompt
// "new" actions create a TODO from the prompt (Claude plans and works it); "task" actions post the
// prompt into the TODO you have open. "ask" shows a box (voice works) for details before running.
const ACTIONS = path.join(DATA, 'actions');
const WHERE = ['new', 'task'];
const DEFAULT_ACTIONS = [
  { title: 'After a meeting', icon: '📝', where: 'new', ask: 'Which meeting, and anything you want to add? (Leave blank for the one that just ended.)', prompt:
`Wrap up the meeting I just had (or the one named in the details).

1. Find it on my calendar: title, time, attendees.
2. Gather what was said: meeting notes or transcripts (Notion, Google Docs, Zoom/Meet recordings), and
   related Slack threads or emails from around the meeting.
3. Save \`meeting-notes.md\`: summary, decisions, open questions, and action items with owner and due date.
4. Add a TODO for each action item that is mine.
5. Draft a follow-up to the attendees (email or Slack, whichever the team uses) as a draft. Don't send it.` },
  { title: 'Draft a reply', icon: '✉️', where: 'task', ask: 'Anything the reply must say?', prompt:
`Draft the next message I should send for this TODO (email, Slack or Jira comment, whichever fits), based on
everything in this thread. Save it as a draft or an artifact, show it in your reply, and don't send it.` },
  { title: 'Dig deeper', icon: '🔎', where: 'task', ask: '', prompt:
`Research this TODO more deeply. Check every source you can reach for anything we haven't looked at yet,
update the artifacts with what you find, and tell me what changed and whether the plan should change.` },
];

async function actionFiles() {
  try { return (await fsp.readdir(ACTIONS)).filter((f) => /^\d+.*\.md$/.test(f)).sort(); } catch { return []; }
}
async function seedActions() {
  if (fs.existsSync(ACTIONS)) return; // you deleted them on purpose, or already have some
  await fsp.mkdir(ACTIONS, { recursive: true });
  for (const a of DEFAULT_ACTIONS) await createAction(a);
}
async function findActionFile(id) {
  const num = String(parseInt(id, 10));
  const hit = (await actionFiles()).find((f) => String(parseInt(f, 10)) === num);
  return hit ? path.join(ACTIONS, hit) : null;
}
async function readAction(file) {
  const { meta, body } = parseDoc(await fsp.readFile(file, 'utf8'));
  return {
    id: meta.id || String(parseInt(path.basename(file), 10)),
    title: meta.title || path.basename(file, '.md'),
    icon: meta.icon || '⚡',
    where: WHERE.includes(meta.where) ? meta.where : 'new',
    ask: meta.ask || '',
    cwd: meta.cwd || DEFAULT_CWD,
    prompt: body,
    file: path.relative(DATA, file),
  };
}
async function listActions() {
  const out = [];
  for (const f of await actionFiles()) { try { out.push(await readAction(path.join(ACTIONS, f))); } catch { /* skip */ } }
  return out;
}
function cleanAction({ title, icon, where, ask, prompt, cwd }, partial = false) {
  if (!partial || title !== undefined) { if (!String(title || '').trim()) throw httpError(400, 'title is required'); }
  if (!partial || prompt !== undefined) { if (!String(prompt || '').trim()) throw httpError(400, 'prompt is required'); }
  if (where !== undefined && !WHERE.includes(where)) throw httpError(400, `where must be one of ${WHERE.join(', ')}`);
  let full;
  if (cwd !== undefined && String(cwd).trim()) {
    full = path.resolve(String(cwd).trim().replace(/^~(?=$|\/)/, os.homedir()));
    if (!fs.existsSync(full)) throw httpError(400, `working directory does not exist: ${full}`);
  }
  return { title: title?.trim(), icon: icon !== undefined ? ([...String(icon).trim()].slice(0, 2).join('') || '⚡') : undefined, where, ask: ask?.trim(), prompt, cwd: full };
}
async function createAction(input) {
  const a = cleanAction(input);
  await fsp.mkdir(ACTIONS, { recursive: true });
  const id = String((await actionFiles()).reduce((max, f) => Math.max(max, parseInt(f, 10) || 0), 0) + 1);
  const file = path.join(ACTIONS, `${id.padStart(4, '0')}-${slugify(a.title)}.md`);
  await writeAtomic(file, serializeDoc({ id, title: a.title, icon: a.icon || '⚡', where: a.where || 'new', ask: a.ask || undefined, cwd: a.cwd }, a.prompt));
  return readAction(file);
}
async function updateAction(id, patch) {
  const file = await findActionFile(id);
  if (!file) throw httpError(404, 'action not found');
  const a = cleanAction(patch, true);
  const { meta, body } = parseDoc(await fsp.readFile(file, 'utf8'));
  for (const k of ['title', 'icon', 'where']) if (a[k] !== undefined) meta[k] = a[k];
  if (patch.ask !== undefined) { if (a.ask) meta.ask = a.ask; else delete meta.ask; }
  if (patch.cwd !== undefined) { if (a.cwd) meta.cwd = a.cwd; else delete meta.cwd; }
  await writeAtomic(file, serializeDoc(meta, a.prompt !== undefined ? a.prompt : body));
  return readAction(file);
}
async function deleteAction(id) {
  const file = await findActionFile(id);
  if (!file) throw httpError(404, 'action not found');
  await fsp.rm(file, { force: true });
}
async function runAction(id, { task, details = '', project } = {}) {
  const file = await findActionFile(id);
  if (!file) throw httpError(404, 'action not found');
  const a = await readAction(file);
  const extra = String(details).trim();
  if (a.where === 'task') {
    if (!task) throw httpError(400, `"${a.title}" runs on a TODO: open one first`);
    const dir = await findTaskDir(task);
    if (!dir) throw httpError(404, 'task not found');
    if ((await readTaskMeta(dir)).meta.claude === 'off') throw httpError(400, 'Claude is off for this TODO: turn it on first');
    const t = await addComment(task, { body: `**${a.icon} ${a.title}**\n\n${a.prompt}${extra ? `\n\n${extra}` : ''}` });
    return { task: t.id };
  }
  const body = `${a.prompt}${extra ? `\n\n## Details\n\n${extra}` : ''}`;
  const t = await createTask({
    title: extra ? '' : `${a.title} · ${runLabel(new Date())}`,
    titleFrom: extra ? `${a.title}: ${extra}` : undefined,
    body, cwd: a.cwd !== DEFAULT_CWD ? a.cwd : undefined, action: a.id, project: project || undefined,
  });
  return { task: t.id };
}
await seedActions();

// ---------- live updates (SSE) ----------
const clients = new Set();
let pending = null;
function broadcast() {
  clearTimeout(pending);
  pending = setTimeout(() => { for (const res of clients) res.write(`data: changed\n\n`); }, 120);
}
for (const d of [TASKS, SCHEDULES, ACTIONS, PROJECTS]) {
  try { fs.watch(d, { recursive: true }, (_e, f) => { if (!f || !String(f).endsWith('.tmp')) broadcast(); }); }
  catch (e) { console.warn(`fs.watch unavailable for ${d}; live refresh is limited:`, e.message); }
}

// ---------- http ----------
function httpError(status, message) { return Object.assign(new Error(message), { status }); }

function send(res, status, data, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) throw httpError(413, 'too large'); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw httpError(400, 'invalid JSON'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return send(res, 200, await fsp.readFile(path.join(ROOT, 'public', 'index.html')), 'text/html; charset=utf-8');
    }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': hi\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/meta' && req.method === 'GET') {
      return send(res, 200, { user: USER, statuses: STATUSES, dataDir: DATA, defaultCwd: DEFAULT_CWD, permissionMode: PERMISSION_MODE });
    }
    let m;
    if (p === '/api/tasks' && req.method === 'GET') return send(res, 200, await listTasks());
    if (p === '/api/cron' && req.method === 'GET') {
      const expr = url.searchParams.get('expr') || '';
      try {
        parseCron(expr);
        const next = []; let from = new Date();
        for (let i = 0; i < 3; i++) { const n = nextRun(expr, from); if (!n) break; next.push(n.toISOString()); from = n; }
        return send(res, 200, { valid: !!next.length, description: describeCron(expr), next, error: next.length ? null : 'never fires' });
      } catch (e) { return send(res, 200, { valid: false, error: e.message }); }
    }
    if (p === '/api/schedules' && req.method === 'GET') return send(res, 200, await listSchedules());
    if (p === '/api/schedules' && req.method === 'POST') return send(res, 201, await createSchedule(await readBody(req)));
    if ((m = /^\/api\/schedules\/(\d+)$/.exec(p))) {
      if (req.method === 'GET') {
        const dir = await findScheduleDir(m[1]);
        if (!dir) throw httpError(404, 'schedule not found');
        return send(res, 200, await readSchedule(dir, true));
      }
      if (req.method === 'PATCH') return send(res, 200, await updateSchedule(m[1], await readBody(req)));
      if (req.method === 'DELETE') { await deleteSchedule(m[1]); return send(res, 200, { deleted: true }); }
    }
    if ((m = /^\/api\/schedules\/(\d+)\/run$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, await runSchedule(m[1], 'manual'));
    }
    if (p === '/api/projects' && req.method === 'GET') return send(res, 200, await listProjects());
    if (p === '/api/projects' && req.method === 'POST') return send(res, 201, await createProject(await readBody(req)));
    if ((m = /^\/api\/projects\/([^/]+)\/context-file$/.exec(p)) && req.method === 'GET') {
      const dir = await findProjectDir(decodeURIComponent(m[1]));
      if (!dir) throw httpError(404, 'project not found');
      const root = (await readProjectMeta(dir)).meta.context;
      if (!root) throw httpError(404, 'this project has no context folder');
      const rel = url.searchParams.get('path') || '';
      const full = path.resolve(root, rel);
      if (!full.startsWith(path.resolve(root) + path.sep)) throw httpError(400, 'bad path');
      let st; try { st = await fsp.stat(full); } catch { throw httpError(404, 'file not found'); }
      if (!st.isFile()) throw httpError(400, 'not a file');
      let text = null;
      if (st.size <= 1048576) { const buf = await fsp.readFile(full); if (!buf.includes(0)) text = buf.toString('utf8'); }
      return send(res, 200, { path: rel, size: st.size, modified: st.mtime.toISOString(), text });
    }
    if ((m = /^\/api\/projects\/([^/]+)$/.exec(p))) {
      if (req.method === 'GET') {
        const dir = await findProjectDir(decodeURIComponent(m[1]));
        if (!dir) throw httpError(404, 'project not found');
        const proj = await readProject(dir, await listTasks());
        if (proj.context) proj.contextFiles = fs.existsSync(proj.context) ? await listContextFiles(proj.context) : { missing: true, files: [] };
        return send(res, 200, proj);
      }
      if (req.method === 'PATCH') return send(res, 200, await updateProject(decodeURIComponent(m[1]), await readBody(req)));
      if (req.method === 'DELETE') { await deleteProject(decodeURIComponent(m[1])); return send(res, 200, { deleted: true }); }
    }
    if (p === '/api/actions' && req.method === 'GET') return send(res, 200, await listActions());
    if (p === '/api/actions' && req.method === 'POST') return send(res, 201, await createAction(await readBody(req)));
    if ((m = /^\/api\/actions\/(\d+)$/.exec(p))) {
      if (req.method === 'PATCH') return send(res, 200, await updateAction(m[1], await readBody(req)));
      if (req.method === 'DELETE') { await deleteAction(m[1]); return send(res, 200, { deleted: true }); }
    }
    if ((m = /^\/api\/actions\/(\d+)\/run$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, await runAction(m[1], await readBody(req)));
    }
    if (p === '/api/tasks' && req.method === 'POST') {
      const b = await readBody(req);
      // Only Claude's follow-ups and action runs set these; keep the public fields simple.
      return send(res, 201, await createTask({ title: b.title, body: b.body, status: b.status, cwd: b.cwd, claude: b.claude, from: b.from, project: b.project, manual: !!b.manual }));
    }

    if ((m = /^\/api\/tasks\/([^/]+)$/.exec(p))) {
      if (req.method === 'GET') {
        const dir = await findTaskDir(m[1]);
        if (!dir) throw httpError(404, 'task not found');
        return send(res, 200, await readTask(dir));
      }
      if (req.method === 'PATCH') return send(res, 200, await updateTask(m[1], await readBody(req)));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/comments$/.exec(p)) && req.method === 'POST') {
      const b = await readBody(req);
      return send(res, 201, await addComment(m[1], { body: b.body, parent: b.parent, author: b.author, doc: b.doc, anchor: b.anchor, quote: b.quote }));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/artifacts\/(.+)$/.exec(p))) {
      const dir = await findTaskDir(m[1]);
      if (!dir) throw httpError(404, 'task not found');
      const full = safeArtifactPath(dir, decodeURIComponent(m[2]));
      if (req.method === 'GET') {
        let data;
        try { data = await fsp.readFile(full); } catch { throw httpError(404, 'artifact not found'); }
        const ext = path.extname(full).slice(1).toLowerCase();
        const type = MIME[ext] || (TEXT_EXT.test(full) ? 'text/plain' : 'application/octet-stream');
        // Served as data, never as an active page: HTML/SVG artifacts are shown as source or in a sandbox.
        res.writeHead(200, {
          'Content-Type': type.startsWith('text/') || type === 'application/json' ? `${type}; charset=utf-8` : type,
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
        });
        return res.end(data);
      }
      if (req.method === 'PUT') {
        const { content } = await readBody(req);
        if (typeof content !== 'string') throw httpError(400, 'content (string) is required');
        await fsp.mkdir(path.dirname(full), { recursive: true });
        await writeAtomic(full, content);
        return send(res, 200, { saved: path.relative(artifactsDir(dir), full) });
      }
      if (req.method === 'DELETE') {
        await fsp.rm(full, { force: true });
        return send(res, 200, { deleted: true });
      }
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/wrap-up$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, await wrapUp(m[1], await readBody(req)));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/read$/.exec(p)) && req.method === 'POST') {
      const { read = true } = await readBody(req);
      return send(res, 200, await markRead(m[1], read !== false));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/questions\/answer$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, await answerQuestion(m[1], await readBody(req)));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/plan\/step$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, await planStep(m[1], await readBody(req)));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/(compact|fresh|plan)$/.exec(p)) && req.method === 'POST') {
      const dir = await findTaskDir(m[1]);
      if (!dir) throw httpError(404, 'task not found');
      enqueue(String(parseInt(m[1], 10)), { kind: m[2] });
      return send(res, 202, { queued: m[2] });
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/stop$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, { stopped: stopRun(String(parseInt(m[1], 10))) });
    }
    send(res, 404, { error: 'not found' });
  } catch (err) {
    send(res, err.status || 500, { error: err.message });
  }
});

// Resolves with the port once listening; rejects (e.g. EADDRINUSE) instead of crashing,
// so the Electron shell can attach to an already-running duet-lite instead.
export const ready = new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(PORT, "127.0.0.1", () => {
    const port = server.address().port;
    console.log(`duet-lite → http://localhost:${port}`);
    console.log(`data dir  → ${DATA}`);
    console.log(`claude    → ${CLAUDE_BIN} (permission mode: ${PERMISSION_MODE}, chrome: ${USE_CHROME}, default cwd: ${DEFAULT_CWD})`);
    console.log(`policy    → ${POLICY_FILE} + hooks/drafts-only.js (sends blocked, drafts allowed)`);
    resolve(port);
  });
});
// Plain `node server.js`: fail loudly on a port clash.
if (!process.versions.electron) ready.catch((e) => { console.error(e.message); process.exit(1); });
