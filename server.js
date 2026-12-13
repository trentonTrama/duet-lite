#!/usr/bin/env node
// @ts-nocheck: has type errors today; remove this line once they're fixed.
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
import { verdict, approvable } from './hooks/policy.js';
import { parseCron, nextRun, describeCron } from './lib/cron.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(process.env.DUET_DATA || path.join(ROOT, 'data'));
const TASKS = path.join(DATA, 'tasks');
const PORT = Number(process.env.PORT || 4317);
const USER = process.env.DUET_USER || os.userInfo().username;
const STATUSES = ['open', 'in-progress', 'blocked', 'done', 'dismissed'];
// Done and dismissed TODOs are closed: off the active list, but still remembered (a meeting won't re-add them).
const isClosed = (t) => t.status === 'done' || t.status === 'dismissed';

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
  // The CLI's own auto-memory (~/.claude/projects/<dir>/memory/) would compete with duet-lite's memory and
  // swallow "remember this" into files the app never shows. duet-lite's memory is the only one runs use.
  autoMemoryEnabled: false,
  hooks: {
    PreToolUse: [{ matcher: 'mcp__.*', hooks: [{ type: 'command', command: `${NODE_CMD} "${path.join(ROOT, 'hooks', 'drafts-only.js')}"` }] }],
  },
});

// Second, independent guard for the drafts-only policy: tools the policy blocks are
// removed from Claude entirely via --disallowedTools. The list is learned from each
// run's tool list (so newly connected tools are picked up) and kept on disk.
// Slack and Jira tools (approvable) stay visible to Claude: the hook queues every call to them for the
// user's approval and lets it through only in the run the user starts by approving that exact call.
const BLOCKED_FILE = path.join(DATA, 'blocked-tools.json');
const APPROVALS = path.join(DATA, 'approvals');
const blockedTools = new Set();
try { for (const t of JSON.parse(fs.readFileSync(BLOCKED_FILE, 'utf8'))) if (!approvable(t)) blockedTools.add(t); } catch { /* first run */ }
function learnBlocked(tools = []) {
  let added = false;
  for (const t of tools) if (!blockedTools.has(t) && verdict(t) && !approvable(t)) { blockedTools.add(t); added = true; }
  if (added) fs.writeFileSync(BLOCKED_FILE, JSON.stringify([...blockedTools].sort(), null, 2) + '\n');
}

// The child `claude` must behave like a fresh terminal session, not inherit the
// state of whatever launched this server (e.g. the Claude desktop app sets vars that
// make MCP connections non-blocking or hand auth refresh to the parent).
// extra: DUET_TASK_ID / DUET_APPROVAL_ID for the drafts-only hook (see hooks/drafts-only.js).
function childEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDE|CLAUDECODE|MCP_|ELECTRON_|DUET_TASK_ID$|DUET_APPROVAL_ID$)/.test(k) || ['DISABLE_MICROCOMPACT', 'DISABLE_AUTOUPDATER'].includes(k)) continue;
    env[k] = v;
  }
  env.DUET_APPROVALS = APPROVALS;
  for (const [k, v] of Object.entries(extra)) if (v) env[k] = String(v);
  env.MCP_CONNECTION_NONBLOCKING = 'false'; // wait for MCP servers before the first turn
  env.ENABLE_CLAUDEAI_MCP_SERVERS = 'true'; // include claude.ai connectors (Slack, Jira, ...)
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'; // see HOOK_SETTINGS: only duet-lite's memory, never the CLI's own
  return env;
}

fs.mkdirSync(TASKS, { recursive: true });
fs.mkdirSync(APPROVALS, { recursive: true });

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
  const mine = (tasks || []).filter((t) => t.project === id && !t.meeting);
  return {
    id, key: meta.key || `P${id}`, title: meta.title || path.basename(dir),
    status: PROJECT_STATUSES.includes(meta.status) ? meta.status : 'active',
    cwd: meta.cwd || null, context: meta.context || null, body, created: meta.created || null, updated: meta.updated || null,
    dir: path.relative(DATA, dir),
    counts: tasks ? {
      total: mine.length, done: mine.filter(isClosed).length,
      open: mine.filter((t) => !isClosed(t)).length, unread: mine.filter((t) => t.unread > 0).length,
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
// ---------- meetings ----------
// data/meetings/events.json  cached calendar events and recordings, merged: { events: { <id>: event }, weeks: { <from ISO>: synced ISO } }
// data/meetings/links.json   what you decided: { meetings: { <id>: { project, task } }, series: { <series key>: { project } } }
// Events come from your calendar and meeting recorders through Claude's own tools (claude.ai connectors or
// MCP servers), so duet-lite needs no API keys. A meeting gets a conversation (a hidden "meeting task" with
// threads and artifacts: prep.md, transcript.md, summary.md) only once you act on it.
const MEETINGS = path.join(DATA, 'meetings');
fs.mkdirSync(MEETINGS, { recursive: true });
const EVENTS_FILE = path.join(MEETINGS, 'events.json');
const LINKS_FILE = path.join(MEETINGS, 'links.json');
// transcript.md is the cleaned transcript; transcript-raw.md is exactly what was pulled or pasted.
const MEETING_DOCS = { agenda: 'agenda.md', prep: 'prep.md', summary: 'summary.md', transcript: 'transcript.md', rawTranscript: 'transcript-raw.md' };
// The clean-transcript skill ships with duet-lite. Runs use it by path, since a task's working folder may be elsewhere.
const CLEAN_SKILL_DIR = path.join(ROOT, '.claude', 'skills', 'clean-transcript');
const CLEAN_SKILL = path.join(CLEAN_SKILL_DIR, 'SKILL.md');
const VTT_TO_MD = path.join(CLEAN_SKILL_DIR, 'scripts', 'vtt-to-md.mjs');
const MEETINGS_MODEL = process.env.DUET_MEETINGS_MODEL || '';
const MEETINGS_AUTO_SYNC_MIN = Number(process.env.DUET_MEETINGS_AUTO_SYNC ?? 60);

async function readJson(file, fallback) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return fallback; }
}
const readEvents = async () => { const s = await readJson(EVENTS_FILE, {}); return { events: s.events || {}, weeks: s.weeks || {} }; };
const readLinks = async () => { const s = await readJson(LINKS_FILE, {}); return { meetings: s.meetings || {}, series: s.series || {} }; };
const writeEvents = (s) => writeAtomic(EVENTS_FILE, JSON.stringify(s, null, 1));
const writeLinks = (s) => writeAtomic(LINKS_FILE, JSON.stringify(s, null, 1));

const normTitle = (t) => String(t || '').toLowerCase().replace(/\b(re|fwd?)\b:?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Recurring events share their calendar series id; recordings with no calendar event group by title.
const seriesKey = (ev) => ev.seriesId ? `s:${ev.seriesId}` : ev.source === 'recording' && normTitle(ev.title) ? `t:${normTitle(ev.title)}` : null;
const zoomId = (s) => /zoom\.us\/(?:j|my|s)\/(\d{9,12})/.exec(String(s || ''))?.[1] || null;

function cleanPeople(list) {
  return (Array.isArray(list) ? list : []).slice(0, 200).map((a) => typeof a === 'string' ? { name: a } : {
    name: String(a?.name || '').slice(0, 120) || undefined, email: String(a?.email || '').slice(0, 200) || undefined,
    self: a?.self ? true : undefined, response: a?.response ? String(a.response).slice(0, 20) : undefined,
  }).filter((a) => a.name || a.email);
}
function cleanEvent(raw, source) {
  const start = Date.parse(raw?.start), end = Date.parse(raw?.end);
  if (!raw || !raw.id || Number.isNaN(start)) return null;
  return {
    title: String(raw.title || '(no title)').slice(0, 300),
    start: new Date(start).toISOString(),
    end: new Date(Number.isNaN(end) || end < start ? start + 30 * 60000 : end).toISOString(),
    allDay: raw.allDay ? true : undefined,
    attendees: cleanPeople(raw.attendees),
    organizer: raw.organizer ? String(raw.organizer).slice(0, 200) : undefined,
    seriesId: raw.seriesId ? String(raw.seriesId).slice(0, 300) : undefined,
    location: raw.location ? String(raw.location).slice(0, 300) : undefined,
    joinUrl: raw.joinUrl ? String(raw.joinUrl).slice(0, 500) : undefined,
    description: raw.description ? String(raw.description).slice(0, 4000) : undefined,
    source,
  };
}
function cleanRecording(raw) {
  if (!raw || !raw.id || Number.isNaN(Date.parse(raw.start))) return null;
  return {
    source: String(raw.source || 'recorder').slice(0, 40), id: String(raw.id).slice(0, 300),
    meetingId: raw.meetingId ? String(raw.meetingId).replace(/\s/g, '').slice(0, 40) : undefined,
    title: String(raw.title || '').slice(0, 300), start: new Date(Date.parse(raw.start)).toISOString(),
    end: raw.end && !Number.isNaN(Date.parse(raw.end)) ? new Date(Date.parse(raw.end)).toISOString() : undefined,
    hasTranscript: raw.hasTranscript ? true : raw.hasTranscript === false ? false : undefined,
    url: raw.url ? String(raw.url).slice(0, 500) : undefined,
    attendees: cleanPeople(raw.attendees),
  };
}
function titleMatch(a, b) {
  const x = normTitle(a), y = normTitle(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const wa = new Set(x.split(' ')), wb = y.split(' ');
  return wb.filter((w) => wa.has(w)).length / Math.max(wa.size, wb.length) >= 0.5;
}
// Attach a recording to the calendar event it came from: same Zoom meeting id, else close in time and a similar title.
function matchRecording(rec, events) {
  const t = Date.parse(rec.start);
  let best = null, bestGap = Infinity;
  for (const ev of Object.values(events)) {
    if (ev.source === 'recording' || ev.cancelled) continue;
    const gap = Math.abs(Date.parse(ev.start) - t);
    if (gap > 12 * 3600000) continue;
    const zid = zoomId(ev.joinUrl) || zoomId(ev.location) || zoomId(ev.description);
    if (rec.meetingId && zid && zid === rec.meetingId && gap < bestGap) { best = ev; bestGap = gap; continue; }
    if (gap <= 20 * 60000 && titleMatch(ev.title, rec.title) && gap < bestGap) { best = ev; bestGap = gap; }
  }
  return best;
}

// Which project a meeting belongs to: its own link, else its series' link.
function meetingProject(ev, links) {
  const own = links.meetings[ev.id];
  if (own && own.project !== undefined) return { project: own.project || null, via: own.project ? 'meeting' : 'none' };
  const sk = seriesKey(ev);
  const s = sk && links.series[sk];
  if (s?.project) return { project: s.project, via: 'series' };
  return { project: null, via: null };
}
function meetingView(ev, links, tasksById) {
  const { project, via } = meetingProject(ev, links);
  const taskId = links.meetings[ev.id]?.task || null;
  const t = taskId ? tasksById.get(taskId) : null;
  const docs = {};
  for (const [k] of Object.entries(MEETING_DOCS)) docs[k] = !!t?.meetingDocs?.includes(k);
  return {
    ...ev, series: seriesKey(ev), project, projectVia: via,
    suggestedProject: !project && via !== 'none' && ev.suggestedProject ? ev.suggestedProject : null,
    taskId: t ? t.id : null, docs, unread: t?.unread || 0, running: !!t?.agent?.running, activity: t?.agent?.activity || null,
  };
}
async function listMeetings({ from, to, project, series } = {}) {
  const [{ events, weeks }, links, tasks] = await Promise.all([readEvents(), readLinks(), listTasks()]);
  const tasksById = new Map(tasks.map((t) => [t.id, t]));
  const f = from ? Date.parse(from) : -Infinity, tt = to ? Date.parse(to) : Infinity;
  const out = [];
  for (const ev of Object.values(events)) {
    const s = Date.parse(ev.start);
    if (s < f || s >= tt) continue;
    const v = meetingView(ev, links, tasksById);
    if (project && v.project !== project) continue;
    if (series && v.series !== series) continue;
    out.push(v);
  }
  out.sort((a, b) => a.start.localeCompare(b.start));
  return { events: out, weeks, sync: syncStatus(), autoSyncMinutes: MEETINGS_AUTO_SYNC_MIN };
}
async function getMeeting(id) {
  const [{ events }, links, tasks] = await Promise.all([readEvents(), readLinks(), listTasks()]);
  const ev = events[id];
  if (!ev) throw httpError(404, 'meeting not found');
  const tasksById = new Map(tasks.map((t) => [t.id, t]));
  const v = meetingView(ev, links, tasksById);
  // The rest of its series, newest first, so the page can show "earlier in this series".
  const seriesItems = v.series ? Object.values(events).filter((e) => seriesKey(e) === v.series && e.id !== ev.id)
    .map((e) => meetingView(e, links, tasksById)).sort((a, b) => b.start.localeCompare(a.start)) : [];
  const out = { ...v, seriesItems, seriesCount: seriesItems.length + 1, todos: [], text: {} };
  if (v.taskId) {
    // TODOs it created, then ones you already had that came up again in it.
    out.todos = [...tasks.filter((t) => t.fromMeeting === v.taskId), ...tasks.filter((t) => t.mentionedIn.includes(v.taskId))]
      .map((t) => ({ id: t.id, title: t.title, status: t.status, unread: t.unread, repeat: t.fromMeeting !== v.taskId }));
    const dir = await findTaskDir(v.taskId);
    if (dir) for (const [k, name] of Object.entries(MEETING_DOCS)) {
      if (k === 'transcript' || k === 'rawTranscript') continue; // can be huge: opened as an artifact instead
      const txt = await readArtifactText(dir, name);
      if (txt) out.text[k] = txt.slice(0, 200000);
    }
  }
  return out;
}

// What Claude is told about a meeting: when, who, the invite, and how earlier meetings in its series went.
const fmtWhen = (ev) => {
  const s = new Date(ev.start), e = new Date(ev.end);
  const day = s.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const tm = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return ev.allDay ? `${day} (all day)` : `${day}, ${tm(s)}–${tm(e)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
};
async function meetingBrief(ev, { history = true } = {}) {
  const me = ev.attendees?.find((a) => a.self);
  const people = (ev.attendees || []).map((a) => `- ${[a.name, a.email && `<${a.email}>`].filter(Boolean).join(' ')}${a.self ? ' (me)' : ''}${a.response ? ` — ${a.response}` : ''}`).join('\n');
  let hist = '';
  if (history && seriesKey(ev)) {
    const { events } = await readEvents();
    const links = await readLinks();
    const tasks = await listTasks();
    const earlier = Object.values(events).filter((e) => seriesKey(e) === seriesKey(ev) && e.start < ev.start && !e.cancelled)
      .sort((a, b) => b.start.localeCompare(a.start)).slice(0, 3);
    const parts = [];
    for (const e of earlier) {
      const tid = links.meetings[e.id]?.task;
      const dir = tid ? await findTaskDir(tid) : null;
      const summary = dir ? await readArtifactText(dir, MEETING_DOCS.summary) : '';
      const todos = tid ? tasks.filter((t) => t.fromMeeting === tid || t.mentionedIn.includes(tid))
        .map((t) => `  - #${t.id} [${t.status}] ${t.title}${t.fromMeeting === tid ? '' : ' (already on my list; came up again)'}`).join('\n') : '';
      parts.push(`### ${fmtWhen(e)}${summary ? `\n${summary.trim().slice(0, 2500)}` : '\n(no summary saved)'}${todos ? `\nTODOs I took from it:\n${todos}` : ''}`);
    }
    if (parts.length) hist = `\n## Earlier meetings in this series\n${parts.join('\n\n')}\n`;
  }
  return `## Meeting: ${ev.title}
- When: ${fmtWhen(ev)}
${ev.organizer ? `- Organizer: ${ev.organizer}\n` : ''}${ev.location ? `- Location: ${ev.location}\n` : ''}${ev.joinUrl ? `- Join link: ${ev.joinUrl}\n` : ''}${me ? `- I am: ${[me.name, me.email].filter(Boolean).join(' ')}\n` : ''}${ev.recording ? `- Recording found by sync: ${ev.recording.source} id ${ev.recording.id}${ev.recording.meetingId ? ` (meeting ${ev.recording.meetingId})` : ''}${ev.recording.url ? ` ${ev.recording.url}` : ''}${ev.recording.hasTranscript ? ', has a transcript' : ''}\n` : ''}${people ? `\nAttendees:\n${people}\n` : ''}${ev.description ? `\nInvite description:\n${ev.description}\n` : ''}${hist}`;
}

function prepPrompt(brief) {
  return `Help me prepare for this meeting.

${brief}
1. Work out what it's about and where things stand. Use the invite, the earlier meetings in the series (their
   summaries and the TODOs I took, above), the project brief and context folder if there is one, and recent
   Slack, email, Jira, docs and calendar context on the topic and the attendees. Read only.
2. Write the artifact \`${MEETING_DOCS.prep}\` (replace it if it exists):
   - **Goal**: one or two lines on why this meeting matters and what I want out of it.
   - **Where things stand**: the facts I need, with links.
   - **Open items from last time**: action items and decisions from earlier meetings in the series, and whether they're done.
   - **People**: who's who and what each likely cares about. Only what helps me.
   - **Talking points and questions**: what I should raise, most important first.
   - **Decisions needed**.
   - **Before the meeting**: anything to read or do first, with links.
   Leave out sections with nothing useful in them.
3. Don't write an agenda here: the agenda lives in \`${MEETING_DOCS.agenda}\`, which I generate and edit separately.
   If it exists, read it and point out anything the agenda is missing. If a pre-read message would help, draft it.
   Draft only: never send it.

Reply in two or three sentences: the one thing to know going in, and anything I must do beforehand.`;
}
// TODOs a meeting might repeat: every open one, plus the ones closed (done or dismissed) in the last
// CLOSED_MATCH_DAYS. Older closed TODOs are left out, so recurring work can come back as a new TODO.
const CLOSED_MATCH_DAYS = 90;
const knownTodo = (t) => t.todo && (!isClosed(t) || Date.now() - new Date(t.updated) < CLOSED_MATCH_DAYS * 864e5);

// Those TODOs, one line each, so a debrief can tell an action item the user already has (or finished, or
// dismissed) from a new one.
async function knownTodoList(limit = 250) {
  const tasks = await listTasks();
  const meetings = new Map(tasks.filter((t) => t.meeting).map((t) => [t.id, t.title]));
  return tasks.filter(knownTodo)
    .sort((a, b) => isClosed(a) - isClosed(b) || String(b.updated).localeCompare(String(a.updated))).slice(0, limit)
    .map((t) => `   - #${t.id} [${t.status}] ${t.title}${t.fromMeeting && meetings.has(t.fromMeeting) ? ` (from "${meetings.get(t.fromMeeting)}")` : ''}`)
    .join('\n');
}

// Word sets for spotting a near-identical TODO title ("Send Q3 deck to Dana" vs "send the Q3 deck to Dana").
const TITLE_STOP = new Set('a an the to for of and or on in with about at by from my our your up re'.split(' '));
function titleWords(title) {
  return new Set(String(title).toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').split(/\s+/)
    .filter((w) => w && !TITLE_STOP.has(w)).map((w) => w.replace(/(?<=\w{3})(?<!s)s$/, '')));
}
function sameTodo(a, b) {
  const A = titleWords(a), B = titleWords(b);
  if (!A.size || !B.size) return false;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both) >= 0.8;
}

function debriefPrompt(brief, provided, saved, openTodos = '', meetingTask = '') {
  const T = MEETING_DOCS.transcript, RAW = MEETING_DOCS.rawTranscript;
  return `This meeting has happened. Help me follow up on it.

${brief}
1. **Get the transcript.** ${provided
    ? `I saved what I pasted, exactly as I pasted it, as \`${RAW}\` in the artifacts folder. Work from that.`
    : saved ? `It was pulled before and saved as \`${RAW}\` in the artifacts folder. Work from that, unless my notes
   below ask you to pull it again.`
    : `Find the transcript, recording or notes. Look in Zoom (cloud recordings, transcripts, AI summaries) and every
   other meeting recorder or notes tool you have (Google Meet or Drive transcripts, Notion meeting notes, Gong,
   Otter, Fireflies, Granola, and so on). Match on date, time, title and attendees. Prefer the full transcript
   (a .vtt caption file is fine) over a summary. Save it exactly as you got it, unedited, as \`${RAW}\` in the
   artifacts folder. If there's only a summary or notes, save that instead. If you find nothing, say so in one
   or two sentences, ask me to paste my notes or the transcript, and stop here.`}
2. **Clean it up** into \`${T}\` (replace it if it exists), and leave \`${RAW}\` as it is.
   - If \`${RAW}\` is a transcript, follow the clean-transcript skill: read ${CLEAN_SKILL} first and do what it says.
     For WebVTT captions (a "WEBVTT" header or "00:00:01.000 --> 00:00:04.000" timing lines), its converter is
     \`node "${VTT_TO_MD}" "<artifacts folder>/${RAW}" --title "<meeting title>" -o "<artifacts folder>/${T}"\`,
     then edit \`${T}\` in place as the skill says. For any other transcript format, apply the skill's editing
     rules directly and use its output format. Use the attendee list above to fix names.
   - If it's only notes or a recorder's summary, copy it to \`${T}\` with light tidying, and say at the top
     that it's notes, not a full transcript.
3. **Summarize.** Write \`${MEETING_DOCS.summary}\` from \`${T}\` (replace it if it exists):
   - **TL;DR**: two or three lines.
   - **Decisions**.
   - **Action items**: \`- [ ] Owner: item (due date)\`, one line each.
   - **Open questions**.
   - **Discussion**: brief notes by topic.
   - **Links mentioned**.
   - **Agenda coverage**: only if \`${MEETING_DOCS.agenda}\` exists. Which agenda items were covered, and which weren't.
4. **Have the summary checked.** Use a subagent (the Agent tool), so the check is done by fresh eyes and not by you.
   Give it the full paths of \`${T}\`, \`${MEETING_DOCS.summary}\` and, if it exists, \`${MEETING_DOCS.agenda}\`,
   and the attendee list. Ask it to read the whole transcript and report, without editing anything:
   decisions, action items (with owner and due date), commitments, open questions, numbers, dates and links that the
   summary misses; anything in the summary the transcript doesn't support, or attributes to the wrong person; and
   agenda items marked covered that weren't, or the reverse. Each point with the speaker and timestamp.
   Then fix \`${MEETING_DOCS.summary}\` for every point you agree with after checking the transcript yourself. Don't
   add a section about the review to the summary.
5. Add each action item that is mine as its own TODO (see "Adding TODOs" below), with the meeting context,
   the due date and links. Other people's action items stay in the summary only.
   **Don't add an item I already have.** I often talk about the same work in several meetings, sometimes after
   I've finished it or dismissed it. Check each item against my TODOs below${openTodos ? '' : ' (there are none right now)'}: open ones, and ones
   I closed in the last ${CLOSED_MATCH_DAYS} days ([done] or [dismissed]). If one already covers it, even in different
   words, don't add a new TODO: post what this meeting said about it (new details, due date, who asked) as a note
   on that TODO. Don't reopen a closed one. If it's done, it was probably just reported in the meeting; if it's
   dismissed, I decided not to do it. Either way, mention it in your reply so I can reopen it if I want.

   curl -s -X POST http://localhost:${PORT}/api/tasks/<id>/comments -H 'content-type: application/json' \\
     -d '{"body": "From the meeting \\"<title>\\" on <date>: <what was said>", "claude": false, "meeting": "${meetingTask}"}'

   ("meeting" links this meeting to that TODO, so each shows the other.)

   Leave out "claude": false only when the meeting changed the work of an open TODO (new scope, a decision, a
   nearer due date), so Claude updates that TODO's plan. Add a new TODO for something I closed only when the
   meeting clearly asks for it to be done again (a new round of recurring work, or work I dismissed that's now
   wanted): add \`"again": true\` to that request. When a new item is new work but closely tied to one of my TODOs
   (the next step of it, blocked by it, the same deliverable for someone else), add \`"related": ["<id>"]\` so
   they're linked. If adding a TODO returns \`"duplicate": true\`, the server found a
   near-identical TODO and posted your text there instead: treat it as already on my list.
${openTodos ? `\n   My TODOs (open first, then recently closed):\n${openTodos}\n` : ''}
6. If a recap message is expected from me, draft it. Draft only: never send it.

Reply briefly: the TL;DR; what the review caught and what you changed (or that it found nothing); the TODOs
you added (#id and title), and the ones already on my list that you added notes to (say which were done or dismissed); where any drafts are; and any words in the transcript you marked [?] or speakers you
couldn't name, so I can check them.`;
}

// Questions about a meeting: answered from its transcript and notes, with the lines that back the answer.
function meetingAskPrompt(question) {
  return `A question about this meeting:

${question}

Answer from what was said. Read \`${MEETING_DOCS.transcript}\` in the artifacts folder (the cleaned transcript), and check
\`${MEETING_DOCS.rawTranscript}\` when exact wording matters. Also use \`${MEETING_DOCS.summary}\`, \`${MEETING_DOCS.agenda}\`
and \`${MEETING_DOCS.prep}\` if they exist. Answer in a few sentences, then quote the lines that back it up, each with
the speaker and timestamp. If the transcript doesn't settle it, say so plainly rather than guess. If there's no
transcript yet, say so, answer from what you have (invite, prep, notes, earlier meetings in the series), and
suggest "Pull transcript & summarize". Read only unless I ask for a change. Don't split this reply into threads.`;
}

const meetingMinutes = (ev) => Math.max(5, Math.round((Date.parse(ev.end) - Date.parse(ev.start)) / 60000));
function agendaPrompt(brief, ev, { instructions, hasAgenda, hasPrep }) {
  const mins = meetingMinutes(ev);
  if (hasAgenda && instructions) {
    return `Revise the agenda for this meeting in \`${MEETING_DOCS.agenda}\`.

My request: ${instructions}

Read the current \`${MEETING_DOCS.agenda}\` first. It may contain my own edits: keep them unless my request says otherwise.
Keep the same format, and keep the time boxes within the meeting's ${mins} minutes. Keep each item's bold title
unless the request is about it: comments on an item are attached to its title. Look things up if the request needs
it (read only). Edit the file in place.

${brief}
Reply in one sentence: what you changed.`;
  }
  return `Draft an agenda for this meeting and save it as \`${MEETING_DOCS.agenda}\`${hasAgenda ? ' (replace the current one)' : ''}.

${brief}
${hasPrep ? `My prep notes are in \`${MEETING_DOCS.prep}\`: build on them.\n` : ''}${instructions ? `What I want from it: ${instructions}\n` : ''}
Use the invite, earlier meetings in the series (open action items and unresolved questions carry over), the project
brief and context folder, and recent Slack, email, Jira and docs. Read only.

Format, in Markdown, short enough to paste into an invite:

# Agenda: <meeting title>
<day and time> · ${mins} min · <attendees' first names>

**Goal:** one line: what we should leave the meeting with.

## Items
1. **<Topic>** (<minutes> min, <owner>): what to cover, and the outcome wanted (decide, align or inform).

## Before the meeting
- pre-reads, with links

## Decisions needed
- ...

Time boxes add up to at most ${mins} minutes, leaving two or three for wrap-up. Put the most important item first.
Give every item a short bold title: I comment on items, and comments attach to the title.
Leave out sections with nothing in them. Don't send it or change the calendar invite.

Reply in one or two sentences: the goal, and anything you weren't sure about.`;
}

// One meeting task per meeting, created the first time you act on it.
const meetingTaskLocks = new Map();
async function ensureMeetingTask(id) {
  if (meetingTaskLocks.has(id)) return meetingTaskLocks.get(id);
  const p = (async () => {
    const { events } = await readEvents();
    const ev = events[id];
    if (!ev) throw httpError(404, 'meeting not found');
    const links = await readLinks();
    const existing = links.meetings[id]?.task;
    if (existing && await findTaskDir(existing)) return existing;
    const { project } = meetingProject(ev, links);
    const t = await createTask({ title: ev.title, body: '', claude: true, project: project || undefined, meeting: id });
    const fresh = await readLinks();
    fresh.meetings[id] = { ...(fresh.meetings[id] || {}), task: t.id };
    await writeLinks(fresh);
    return t.id;
  })();
  meetingTaskLocks.set(id, p);
  try { return await p; } finally { meetingTaskLocks.delete(id); }
}
async function meetingJob(id, kind, { transcript, notes, instructions, question } = {}) {
  if (kind === 'ask') {
    const q = String(question || '').trim().slice(0, 4000);
    if (!q) throw httpError(400, 'question is required');
    const taskId = await ensureMeetingTask(id);
    await addComment(taskId, { body: q, prompt: meetingAskPrompt(q) });
    return { taskId };
  }
  const taskId = await ensureMeetingTask(id);
  const dir = await findTaskDir(taskId);
  if (kind === 'agenda') {
    const ask = String(instructions || '').trim().slice(0, 4000);
    const has = !!(await readArtifactText(dir, MEETING_DOCS.agenda));
    const commentId = await writeComment(dir, { body: ask ? (has ? `Improve the agenda: ${ask}` : `Draft an agenda. ${ask}`) : 'Draft an agenda for this meeting.', author: USER });
    enqueue(taskId, { kind: 'agenda', commentId, meeting: id, instructions: ask });
    return { taskId };
  }
  const provided = typeof transcript === 'string' && transcript.trim();
  const saved = !provided && kind === 'debrief' && !!(await readArtifactText(dir, MEETING_DOCS.rawTranscript));
  // Kept as pasted: Claude cleans it into transcript.md during the debrief.
  if (provided) await writeAtomic(path.join(artifactsDir(dir), MEETING_DOCS.rawTranscript), `${transcript.trim()}\n`);
  const label = kind === 'prep' ? 'Prepare for this meeting.' : provided ? 'Summarize this meeting from the transcript/notes I pasted.' : 'Pull the transcript and summarize this meeting.';
  const commentId = await writeComment(dir, { body: `${label}${notes ? `\n\n${notes}` : ''}`, author: USER });
  enqueue(taskId, { kind, commentId, meeting: id, provided: !!provided, saved, notes: notes || '' });
  return { taskId };
}

async function setMeetingProject(id, { project, series = false }) {
  const { events } = await readEvents();
  const ev = events[id];
  if (!ev) throw httpError(404, 'meeting not found');
  const pid = project ? await projectIdFor(project) : null;
  const links = await readLinks();
  const sk = seriesKey(ev);
  const affected = [id];
  if (series && sk) {
    links.series[sk] = { project: pid || '' };
    // The series link applies to every meeting in it, except ones you linked on their own.
    for (const e of Object.values(events)) if (seriesKey(e) === sk) {
      if (e.id !== id && links.meetings[e.id]?.project !== undefined) continue;
      affected.push(e.id);
    }
    if (links.meetings[id]) delete links.meetings[id].project;
  } else links.meetings[id] = { ...(links.meetings[id] || {}), project: pid || '' };
  await writeLinks(links);
  // Keep the meeting tasks' projects (and so Claude's project context) in step.
  for (const eid of new Set(affected)) {
    const tid = links.meetings[eid]?.task;
    const dir = tid ? await findTaskDir(tid) : null;
    if (dir) await writeTaskMeta(dir, (m) => { if (pid) m.project = pid; else delete m.project; });
  }
  broadcast();
  return getMeeting(id);
}

async function createMeeting({ title, start, end, attendees, project, description }) {
  if (!String(title || '').trim()) throw httpError(400, 'title is required');
  if (Number.isNaN(Date.parse(start))) throw httpError(400, 'start must be a date and time');
  const id = `m:${Date.now().toString(36)}`;
  const people = typeof attendees === 'string' ? attendees.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)
    .map((s) => /@/.test(s) ? { email: s.replace(/^.*<|>.*$/g, ''), name: s.includes('<') ? s.split('<')[0].trim() : undefined } : { name: s }) : attendees;
  const ev = cleanEvent({ id, title, start, end: end || undefined, attendees: people, description }, 'manual');
  const s = await readEvents();
  s.events[id] = { id, ...ev };
  await writeEvents(s);
  if (project) await setMeetingProject(id, { project });
  broadcast();
  return getMeeting(id);
}
async function deleteMeeting(id) {
  const s = await readEvents();
  const ev = s.events[id];
  if (!ev) throw httpError(404, 'meeting not found');
  if (ev.source !== 'manual') throw httpError(400, 'only meetings you added here can be deleted; calendar meetings follow your calendar');
  delete s.events[id];
  await writeEvents(s);
  broadcast();
}

// ---------- syncing from the calendar and meeting recorders ----------
let meetingSync = { running: false, activity: null, started: null, finished: null, error: null, note: null, from: null, to: null };
let meetingSyncProc = null;
const syncStatus = () => ({ ...meetingSync });

function syncPrompt(from, to, projects) {
  const now = new Date();
  const pastEnd = new Date(Math.min(Date.parse(to), now.getTime())).toISOString();
  const projList = projects.filter((p) => p.status !== 'done').map((p) => `- ${p.key}: ${p.title}${p.body ? ` — ${p.body.trim().split('\n')[0].slice(0, 160)}` : ''}`).join('\n');
  return `[Calendar sync from duet-lite, not a conversation] Collect my meetings and reply with JSON only.

Time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}. Now: ${now.toISOString()}.

1. Calendar: list the events on my calendar(s) that start between ${from} and ${to}, using my calendar tools
   (Google Calendar, or whatever calendar you have). Include meetings with other people and blocks I'd prepare
   for; skip events I declined and cancelled ones.
${Date.parse(from) < now.getTime() ? `2. Recordings: list meetings recorded between ${from} and ${pastEnd} in Zoom (cloud recordings, transcripts)
   and in any other meeting recorder or notes tool you have (Google Meet/Drive transcripts, Notion meeting notes,
   Gong, Otter, Fireflies, Granola). Don't fetch transcripts, only list them.` : '2. Recordings: skip (the range is in the future).'}
${projList ? `3. Projects: when a calendar event is clearly about one of these projects, set "project" to its key:\n${projList}` : '3. Projects: none, leave "project" out.'}

Read only: change nothing. If a tool isn't available, skip that part and say so in "notes".
Reply with exactly one JSON object and nothing else:
{"calendar": [{"id": "event id", "title": "", "start": "ISO 8601 with offset", "end": "", "allDay": false,
  "attendees": [{"name": "", "email": "", "self": true, "response": "accepted|declined|tentative|needsAction"}],
  "organizer": "", "seriesId": "recurring event id, if recurring", "location": "", "joinUrl": "",
  "description": "first 1500 characters", "project": "KEY or omit"}],
 "recordings": [{"source": "zoom|meet|notion|…", "id": "", "meetingId": "Zoom meeting number if any", "title": "",
  "start": "", "end": "", "hasTranscript": true, "url": "", "attendees": []}],
 "tools": {"calendar": "the tool or server you used, or null", "recordings": "… or null"},
 "notes": "anything I should know: tools missing, partial results"}
Use null for "calendar" or "recordings" if you couldn't check that source at all (an empty list means none found).`;
}
function parseJsonReply(text) {
  const s = String(text || '').replace(/^```(?:json)?\s*|\s*```\s*$/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON in the reply');
  return JSON.parse(s.slice(a, b + 1));
}
async function syncMeetings({ from, to } = {}) {
  if (meetingSync.running) return syncStatus();
  const f = Date.parse(from), t = Date.parse(to);
  if (Number.isNaN(f) || Number.isNaN(t) || t <= f) throw httpError(400, 'from and to must be dates, from before to');
  if (t - f > 62 * 86400000) throw httpError(400, 'sync at most two months at a time');
  meetingSync = { running: true, activity: 'Reading your calendar and recordings…', started: new Date().toISOString(), finished: null, error: null, note: null, from: new Date(f).toISOString(), to: new Date(t).toISOString() };
  broadcast();
  runMeetingSync(meetingSync.from, meetingSync.to).catch((e) => {
    meetingSync = { ...meetingSync, running: false, finished: new Date().toISOString(), error: e.message };
    broadcast();
  });
  return syncStatus();
}
async function runMeetingSync(from, to) {
  let policy = '';
  try { policy = await fsp.readFile(POLICY_FILE, 'utf8'); } catch { /* optional */ }
  const projects = await listProjectsLite();
  const prompt = syncPrompt(from, to, projects);
  const args = ['-p', prompt, '--output-format', 'json', '--permission-mode', PERMISSION_MODE, '--permission-prompts', 'none',
    '--settings', HOOK_SETTINGS, '--no-session-persistence', '--append-system-prompt', policy];
  if (MEETINGS_MODEL) args.push('--model', MEETINGS_MODEL);
  args.push(...EXTRA_ARGS);
  if (blockedTools.size) args.push('--disallowedTools', ...blockedTools);
  const out = await new Promise((resolve, reject) => {
    let buf = '', err = '';
    let proc;
    try { proc = spawn(CLAUDE_BIN, args, { cwd: DEFAULT_CWD, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return reject(e); }
    meetingSyncProc = proc;
    const timer = setTimeout(() => proc.kill('SIGTERM'), 8 * 60000);
    proc.stdout.on('data', (d) => { buf += d; });
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('close', (code) => {
      clearTimeout(timer); meetingSyncProc = null;
      try {
        const r = JSON.parse(buf.slice(buf.indexOf('{'), buf.lastIndexOf('}') + 1));
        if (r.is_error) return reject(new Error(String(r.result || 'Claude reported an error').slice(0, 300)));
        resolve({ text: r.result, cost: r.total_cost_usd });
      } catch { reject(new Error(code ? `claude exited with code ${code}: ${err.trim().slice(-300)}` : 'no reply from claude')); }
    });
  });
  const data = parseJsonReply(out.text);
  const s = await readEvents();
  const links = await readLinks();
  const fT = Date.parse(from), tT = Date.parse(to);
  let added = 0, updated = 0, removed = 0, recs = 0;
  if (Array.isArray(data.calendar)) {
    const seen = new Set();
    for (const raw of data.calendar) {
      const ev = cleanEvent(raw, 'calendar');
      if (!ev) continue;
      const id = `g:${String(raw.id).slice(0, 300)}`;
      seen.add(id);
      const prev = s.events[id];
      const suggestedProject = raw?.project ? projects.find((p) => p.key === String(raw.project).toUpperCase())?.id : undefined;
      s.events[id] = { id, ...ev, recording: prev?.recording, suggestedProject: suggestedProject || prev?.suggestedProject };
      if (prev) updated++; else added++;
    }
    // Calendar events in the range that are gone were cancelled or declined: drop them, unless you've worked on them.
    for (const ev of Object.values(s.events)) {
      if (ev.source !== 'calendar' || seen.has(ev.id)) continue;
      const st = Date.parse(ev.start);
      if (st < fT || st >= tT) continue;
      if (links.meetings[ev.id]?.task) ev.cancelled = true;
      else { delete s.events[ev.id]; removed++; }
    }
  }
  if (Array.isArray(data.recordings)) {
    for (const raw of data.recordings) {
      const rec = cleanRecording(raw);
      if (!rec) continue;
      recs++;
      const match = matchRecording(rec, s.events);
      if (match) { match.recording = { source: rec.source, id: rec.id, meetingId: rec.meetingId, hasTranscript: rec.hasTranscript, url: rec.url }; continue; }
      const id = `r:${rec.source}:${rec.id}`;
      const ev = cleanEvent({ id, title: rec.title || `${rec.source} meeting`, start: rec.start, end: rec.end, attendees: rec.attendees }, 'recording');
      s.events[id] = { id, ...ev, recording: { source: rec.source, id: rec.id, meetingId: rec.meetingId, hasTranscript: rec.hasTranscript, url: rec.url } };
    }
  }
  s.weeks[from] = new Date().toISOString();
  await writeEvents(s);
  const missing = [data.calendar == null && 'calendar', data.recordings == null && Date.parse(from) < Date.now() && 'recordings'].filter(Boolean);
  meetingSync = {
    ...meetingSync, running: false, activity: null, finished: new Date().toISOString(),
    error: data.calendar == null ? `Claude couldn't read a calendar.${data.notes ? ` ${String(data.notes).slice(0, 300)}` : ''}` : null,
    note: `${added} new, ${updated} updated, ${removed} removed${recs ? `, ${recs} recording${recs === 1 ? '' : 's'}` : ''}${missing.length ? ` · couldn't check ${missing.join(' or ')}` : ''}${data.notes ? ` · ${String(data.notes).slice(0, 200)}` : ''}`,
    tools: data.tools || null, cost: out.cost || null,
  };
  broadcast();
}
function stopMeetingSync() {
  if (meetingSyncProc) { meetingSyncProc.kill('SIGTERM'); return true; }
  return false;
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
      anchor: meta.doc ? meta.anchor || '' : null, item: meta.item === 'true', note: meta.note === 'true',
      quote: meta.quote || null,
      author: meta.author || 'unknown',
      created: meta.created || null,
      error: meta.error === 'true',
      system: meta.system === 'true',
      approval: meta.approval || null, // the Slack / Jira approval this message reports on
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
    todo: !meta.schedule && !meta.meeting,
    meeting: meta.meeting || null,
    fromMeeting: meta.fromMeeting || null,
    mentionedIn: idList(meta.mentionedIn), // meeting tasks this TODO came up in again, after it was added
    related: idList(meta.related), // TODOs linked to this one, both ways
    meetingDocs: meta.meeting ? Object.entries(MEETING_DOCS).filter(([, n]) => artifacts.some((a) => a.name === n)).map(([k]) => k) : null,
    titlePending: meta.titlePending === 'yes', // Claude is still naming this TODO
    from: meta.from || null,
    project: meta.project || null,
    action: meta.action || null,
    hasLessons: artifacts.some((a) => a.name === LESSONS_FILE),
    hasPlan: artifacts.some((a) => a.name === PLAN_FILE),
    // Unanswered open questions from the plan, so the list can show and answer them anywhere.
    questions: parseQuestions(planText).filter((q) => !q.answered),
    approvals: await taskApprovals(id),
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

// ---------- links between TODOs ----------
// Lists of task ids live in task.md as comma-separated values.
const idList = (v) => (v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : []);
const withId = (v, id, on) => { const ids = idList(v).filter((x) => x !== id); if (on) ids.push(id); return ids.join(',') || undefined; };

// Link two TODOs as related (or unlink them). The link is stored on both, so each shows the other.
async function linkTasks(a, b, on = true) {
  const [da, db] = [await findTaskDir(a), await findTaskDir(b)];
  if (!da || !db) throw httpError(404, `no TODO #${da ? b : a}`);
  const [ma, mb] = [(await readTaskMeta(da)).meta, (await readTaskMeta(db)).meta];
  const [ia, ib] = [ma.id || String(parseInt(a, 10)), mb.id || String(parseInt(b, 10))];
  if (ia === ib) throw httpError(400, "a TODO can't be related to itself");
  if (ma.meeting || mb.meeting) throw httpError(400, 'meetings link to TODOs on their own; relate TODOs to TODOs');
  await writeTaskMeta(da, (m) => { m.related = withId(m.related, ib, on); });
  await writeTaskMeta(db, (m) => { m.related = withId(m.related, ia, on); });
  broadcast();
  return readTask(da);
}

// Record that a meeting brought up a TODO you already had. The meeting page lists it, and the TODO lists the meeting.
async function addMention(taskId, meetingTaskId) {
  const [dir, mdir] = [await findTaskDir(taskId), await findTaskDir(meetingTaskId)];
  if (!dir || !mdir) return;
  const mm = (await readTaskMeta(mdir)).meta;
  if (!mm.meeting) throw httpError(400, `#${meetingTaskId} is not a meeting`);
  const mid = mm.id || String(parseInt(meetingTaskId, 10));
  await writeTaskMeta(dir, (m) => { if (m.fromMeeting !== mid) m.mentionedIn = withId(m.mentionedIn, mid, true); });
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

async function createTask({ title, body = '', status = 'open', cwd, claude = true, schedule, from, action, titleFrom, project, manual = false, meeting, again = false, related = [] }) {
  let projectId = await projectIdFor(project);
  const untitled = !title?.trim();
  if (untitled && !String(body).trim()) throw httpError(400, 'give the TODO a title or a description');
  const nameFrom = titleFrom || body;
  if (untitled) title = provisionalTitle(nameFrom);
  let fromId, fromMeeting;
  if (from) {
    // A follow-up Claude added from another TODO. Limit the cascade: follow-ups of follow-ups, and anything
    // past FOLLOW_UP_CAP for one TODO, are created as plain notes (use "Plan it" to bring Claude in).
    const src = await findTaskDir(from);
    if (!src) throw httpError(400, `no TODO #${from}`);
    const srcMeta = (await readTaskMeta(src)).meta;
    if (!projectId && srcMeta.project) projectId = srcMeta.project; // follow-ups stay in the project
    if (srcMeta.meeting) {
      // Action items from a meeting are top-level TODOs that remember which meeting they came from.
      fromMeeting = srcMeta.id || String(parseInt(from, 10));
      const all = await listTasks();
      // The same work often comes up in several meetings. If an open TODO already says the same thing, add this
      // meeting's context to it as a note instead of making a second copy.
      // A TODO you closed counts too, unless Claude says the meeting wants it done again.
      if (!manual && !untitled) {
        const dup = all.find((t) => knownTodo(t) && !(again && isClosed(t)) && sameTodo(t.title, title));
        if (dup) {
          const was = isClosed(dup) ? `, already ${dup.status}` : '';
          const note = `**Came up again in "${srcMeta.title}"**${was} (would have been a new TODO: ${title.trim()})${String(body).trim() ? `\n\n${String(body).trim()}` : ''}`;
          await addComment(dup.id, { body: note, author: CLAUDE_AUTHOR, claude: false });
          await addMention(dup.id, fromMeeting);
          return { ...await readTask(await findTaskDir(dup.id)), duplicate: true };
        }
      }
      const siblings = all.filter((t) => t.fromMeeting === fromMeeting).length;
      if (!manual && siblings >= MEETING_TODO_CAP) claude = false;
    } else {
      // Sub-TODOs are one level deep: a sub-TODO of a sub-TODO hangs off the top-level TODO instead.
      fromId = srcMeta.from || srcMeta.id || String(parseInt(from, 10));
      // The cascade limit is for Claude; a sub-TODO you add yourself (manual) is never held back.
      if (!manual) {
        const siblings = (await listTasks()).filter((t) => t.from === fromId).length;
        if (srcMeta.from || siblings >= FOLLOW_UP_CAP) claude = false;
      }
    }
  }
  let projectCwd = null;
  if (projectId && !String(cwd || '').trim()) { try { projectCwd = (await readProjectMeta(await findProjectDir(projectId))).meta.cwd || null; } catch { /* none */ } }
  const workdir = path.resolve((cwd || '').trim().replace(/^~(?=$|\/)/, os.homedir()) || projectCwd || DEFAULT_CWD);
  if (claude && !fs.existsSync(workdir)) throw httpError(400, `working directory does not exist: ${workdir}`);
  // Trashed TODOs keep their numbers, so links to a deleted #id never point at a new TODO.
  const trashed = await fsp.readdir(TRASH_TASKS).catch(() => []);
  const next = [...await taskDirs(), ...trashed].reduce((max, d) => Math.max(max, parseInt(d, 10) || 0), 0) + 1;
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
    fromMeeting: fromMeeting || undefined, // action item from the meeting task with this id
    meeting: meeting || undefined, // this task is the conversation about meeting <id> (see data/meetings)
    action: action || undefined, // created by an action button
    project: projectId || undefined,
  };
  if (untitled) meta.titlePending = 'yes';
  await writeAtomic(path.join(dir, 'task.md'), serializeDoc(meta, body));
  for (const r of [].concat(related || []).map(String).filter(Boolean)) {
    await linkTasks(id, r).catch((e) => console.error(`relate #${id} to #${r}:`, e.message));
  }
  if (untitled) {
    // Name it first (so Claude's plan and notifications use the real title), then start Claude.
    nameTask(dir, meta.title, nameFrom).finally(() => { if (claude) enqueue(id, { kind: 'start' }); });
  } else if (claude && !meeting) enqueue(id, { kind: 'start' }); // a meeting task waits for prep or debrief
  return readTask(dir);
}

const FOLLOW_UP_CAP = 8;
const MEETING_TODO_CAP = 12;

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

// The thread a TODO's back-and-forth goes on in: the one with the latest message, leaving out
// comments on an artifact (those are about that file). Answers to questions and ticked steps land
// here, so one TODO reads as one conversation instead of a new thread per click.
function mainThread(comments) {
  for (let i = comments.length - 1; i >= 0; i--) {
    const root = threadRoot(comments, comments[i].id);
    if (root && !root.doc) return root.id;
  }
  return undefined;
}

// Claude may split one reply into threads, each starting with a "@@ Title" line.
const THREAD_MARK = /^@@[ \t]+(.+?)[ \t]*$/gm;
function splitThreads(text = '') {
  const marks = [...String(text).matchAll(THREAD_MARK)];
  // One topic isn't worth a thread of its own: it stays in the reply, as a heading.
  if (marks.length < 2) return [{ title: null, body: stripThreadMarks(text).trim() }];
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
    let answer = null, options = [], dismissed = false;
    text = text.replace(/\s*[—–-]+\s*dismissed\s*$/i, () => { dismissed = answered = true; return ''; });
    text = text.replace(/\s*[—–-]+\s*answer:\s*(.+)$/i, (_, a) => { answer = a.trim(); answered = true; return ''; });
    text = text.replace(/\s*[—–-]+\s*options:\s*(.+)$/i, (_, o) => { options = o.split('|').map((x) => x.trim()).filter(Boolean); return ''; });
    out.push({ line, raw: l.trim(), text: text.trim(), options, answered, answer, dismissed });
  });
  return out;
}

// Answer a question: write the answer into the plan at once, then tell Claude. Answers given while Claude
// is busy (or in quick succession) reach it together in one message.
//   mode=send     (default) answer and tell Claude
//   mode=apply    just record the answer in the plan; Claude sees it next time it reads the plan
//   mode=dismiss  strike the question out: not relevant, or not worth deciding. Claude isn't told.
async function answerQuestion(id, { line, raw, answer, mode = 'send' }) {
  if (!['send', 'apply', 'dismiss'].includes(mode)) throw httpError(400, 'bad mode');
  const a = String(answer || '').trim().replace(/\s+/g, ' ');
  if (!a && mode !== 'dismiss') throw httpError(400, 'write an answer');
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
  lines[q.line] = `${indent}- [x] **[?]** ${q.text} — ${mode === 'dismiss' ? 'dismissed' : `answer: ${a}`}`;
  await writeAtomic(file, lines.join('\n'));
  const task = await readTask(dir, false);
  if (!task.claude || mode !== 'send') return readTask(dir);
  const item = { q: q.text, a };
  const run = runs.get(task.id);
  const pending = run?.queue.find((j) => j.answers);
  if (pending) { pending.answers.push(item); pending.body = answersPrompt(pending.answers); broadcast(); }
  const parent = mainThread(await readComments(dir));
  const cid = await writeComment(dir, { body: `❓ ${q.text}\n\n**Answer:** ${a}`, parent, author: USER });
  if (!pending) enqueue(task.id, { kind: 'comment', commentId: cid, answers: [item], body: answersPrompt([item]), parent });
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
  return addComment(id, { body: human, prompt: say[1], parent: thread || mainThread(await readComments(dir)) });
}

// prompt: what Claude is sent, when it differs from what the thread shows (plan step buttons).
async function addComment(id, { body, parent, author, schedule, prompt, doc, anchor, quote, item, claude, fromRun = false }) {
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
    extra = { doc: name, anchor: a || undefined, quote: q || undefined, item: item && a ? 'true' : undefined };
    if (item && a) {
      // A comment on one item of a list (an agenda item): Claude changes just that item when asked.
      let len = '';
      try {
        const tm = (await readTaskMeta(dir)).meta;
        const ev = tm.meeting && (await readEvents()).events[tm.meeting];
        if (ev) len = ` and keep the time boxes within the meeting's ${meetingMinutes(ev)} minutes`;
      } catch { /* not a meeting */ }
      prompt ||= `Comment on the item "${a}" in \`${name}\`${q ? `, about this passage:\n\n> ${q}\n` : ':\n'}\n${body.trim()}\n\n`
        + `If it asks for a change, edit that item in \`${name}\` directly: leave the other items and my own edits as they are${len}. `
        + `If the item's topic changes, keep its bold title recognizable. Say in a line what you changed. Otherwise answer briefly. Don't split this reply into threads.`;
    }
    prompt ||= `Comment on the artifact \`${name}\`${a ? `, section "${a}"` : ' (the whole document)'}${q ? `, about this passage:\n\n> ${q}\n` : ':\n'}\n${body.trim()}\n\n`
      + `If it asks for a change, edit \`${name}\` in your artifacts folder directly and say in a line or two what you changed. Otherwise answer it briefly. Don't split this reply into threads.`;
  }
  // claude: false keeps it a plain note: saved in the thread, not sent to Claude.
  if (claude === false) extra = { ...extra, note: 'true' };
  const cid = await writeComment(dir, { body, parent, author: who, extra });
  const { meta } = await readTaskMeta(dir);
  if (meta.claude !== 'off' && (who !== CLAUDE_AUTHOR || fromRun) && claude !== false) enqueue(meta.id || id, { kind: 'comment', commentId: cid, body: prompt || body, parent, schedule, noSplit: !!doc || undefined });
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
     append "— answer: <answer>". Questions I've ticked and marked "— dismissed" don't matter to me: leave them
     as they are, don't ask them again, and use your judgment where they'd have applied.`;
const isTodo = (task) => !task.schedule && !task.meeting;

function taskIntro(task) {
  const head = task.meeting ? `The meeting "${task.title}" on my calendar` : isTodo(task) ? `TODO #${task.id} on my list: ${task.title}` : `You are working on task #${task.id}: ${task.title}`;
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

// The meeting's details ride along on every run of its conversation (no series history: prep and debrief add that).
async function meetingNote(task) {
  try { const ev = (await readEvents()).events[task.meeting]; return ev ? meetingBrief(ev, { history: false }) : ''; } catch { return ''; }
}

// How replies are shown: collapsed to their first paragraph, with separate threads per topic.
const THREAD_NOTE = `## How your replies are shown
The app shows each message collapsed to its first paragraph until the user clicks it, and the user replies per thread.
- Open every message (and every thread) with one or two plain sentences: the outcome, or the decision you need. Details after.
- Keep the TODO one conversation. Only when a reply covers two or more separate things the user will discuss or act
  on separately (a draft to review, a finding), split it into threads: put a line "@@ <short title>" before each one.
  At most 4. Anything before the first @@ line becomes its own short overview message. Don't split a single answer,
  a single decision you need, or a list of options to pick from.
- When the message says it is a reply in a thread, answer in that thread only and don't use @@ lines.`;

// The TODOs linked to this one, so Claude keeps them consistent and reuses what was done there.
async function relatedNote(task) {
  if (!isTodo(task)) return '';
  const lines = [];
  for (const id of task.related || []) {
    const dir = await findTaskDir(id);
    if (!dir) continue;
    const t = await readTask(dir, false);
    const gist = t.snippet || String(t.body || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    lines.push(`- #${t.id} [${t.status}] ${t.title}${gist ? ` — ${gist}` : ''} (folder: ${dir})`);
  }
  const mtgs = [];
  for (const id of [task.fromMeeting, ...(task.mentionedIn || [])].filter(Boolean)) {
    const dir = await findTaskDir(id);
    if (dir) mtgs.push(`- ${(await readTaskMeta(dir)).meta.title} (artifacts: ${artifactsDir(dir)})`);
  }
  const how = `To link another TODO as related when the work turns out to be connected:
curl -s -X POST http://localhost:${PORT}/api/tasks/${task.id}/related -H 'content-type: application/json' -d '{"id": "<id>"}'`;
  return `## Related TODOs
${lines.length ? `Linked to this TODO. Read their folders when they bear on this one, and keep things consistent:
${lines.join('\n')}` : 'None linked yet.'}
${mtgs.length ? `\nMeetings where this came up (their ${MEETING_DOCS.summary} and ${MEETING_DOCS.transcript} are in the artifacts folders):\n${mtgs.join('\n')}\n` : ''}
${how}\n\n`;
}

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
messages. The one exception is memory: if a lesson (or something you learned about me, the people involved or
how I work) applies beyond this TODO, save it to memory as the instructions say, or update the memory it
corrects. Reply with the two or three most important lessons, briefly, and what you saved to memory.`;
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
  if (job.kind === 'prep' || job.kind === 'debrief') {
    const ev = (await readEvents()).events[job.meeting || task.meeting];
    if (!ev) return 'This meeting is no longer on the calendar. Say so in one sentence.';
    const brief = await meetingBrief(ev);
    const p = job.kind === 'prep' ? prepPrompt(brief) : debriefPrompt(brief, job.provided, job.saved, await knownTodoList(), task.id);
    return job.notes ? `${p}\n\nMy notes on this:\n${job.notes}` : p;
  }
  if (job.kind === 'agenda') {
    const ev = (await readEvents()).events[job.meeting || task.meeting];
    if (!ev) return 'This meeting is no longer on the calendar. Say so in one sentence.';
    const has = (n) => task.artifacts.some((a) => a.name === n);
    // A revision needs only the meeting's basics; a new agenda gets the series history too.
    const brief = await meetingBrief(ev, { history: !(has(MEETING_DOCS.agenda) && job.instructions) });
    const p = agendaPrompt(brief, ev, { instructions: job.instructions, hasAgenda: has(MEETING_DOCS.agenda), hasPrep: has(MEETING_DOCS.prep) });
    // My notes on agenda items (comments I didn't send to Claude) inform any rework of the agenda.
    const notes = task.comments.filter((c) => c.note).map((c) => {
      const root = threadRoot(task.comments, c.id) || c;
      return root.doc === MEETING_DOCS.agenda ? `- ${root.anchor ? `On "${root.anchor}"` : 'On the agenda'}: ${c.body.replace(/\s+/g, ' ').slice(0, 500)}` : null;
    }).filter(Boolean);
    return notes.length ? `${p}\n\nMy notes on agenda items (for context; I didn't ask you about them):\n${notes.join('\n')}` : p;
  }
  if (job.kind === 'plan' || (job.kind === 'start' && isTodo(task))) return todoPrompt(task, job.kind === 'plan' && !!task.session);
  if (job.kind === 'start') {
    return `${taskIntro(task)}\n\nDo the task. Your final message is posted as a comment in the task's thread, so end with a concise summary of what you did and anything you need from me.`;
  }
  let prompt = job.body;
  if (job.parent) {
    const root = threadRoot(task.comments, job.parent);
    if (root) {
      const label = root.title ? `the thread "${root.title}"` : `the thread ${root.author} started with: "${plainSnippet(root.body).slice(0, 400)}"`;
      // Notes in this thread were never sent to Claude: pass them along now.
      const notes = task.comments.filter((c) => c.note && c.id !== job.commentId && threadRoot(task.comments, c.id)?.id === root.id)
        .map((c) => `- ${c.body.replace(/\s+/g, ' ').slice(0, 800)}`);
      const where = root.doc ? ` It's about \`${root.doc}\`${root.anchor ? `, ${root.item ? 'item' : 'section'} "${root.anchor}"` : ''}: if I ask for a change, edit that directly.` : '';
      prompt = `(This is a reply in ${label}. Answer in that thread only: no @@ thread lines.${where})${notes.length ? `\n\nMy earlier notes in this thread (not sent to you before):\n${notes.join('\n')}` : ''}\n\n${job.body}`;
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
async function invokeClaude(taskId, task, prompt, run, { resume = true, approval } = {}) {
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
  const mem = await memoryNote(task);
  const rel = await relatedNote(task);
  const args = [
    '-p', prompt, '--output-format', 'stream-json', '--verbose',
    '--permission-mode', PERMISSION_MODE, '--permission-prompts', 'none',
    '--add-dir', artDir,
    '--settings', HOOK_SETTINGS,
    // The system prompt is per-invocation, so the policy is re-sent on every resume.
    '--append-system-prompt', `${isTodo(task)
      ? `This conversation is about TODO #${task.id} on the user's list in duet-lite. The user owns the TODO; you help them get it done by planning, researching and drafting. Keep the action plan in ${PLAN_FILE} current as things change.`
      : task.meeting ? `This conversation is about a meeting on the user's calendar, in duet-lite. You help them prepare for it and follow up on it: prep notes, transcript, summary and action items, saved as artifacts (${Object.values(MEETING_DOCS).join(', ')}). When the user asks about what was said or decided, answer from ${MEETING_DOCS.transcript} (the cleaned transcript; ${MEETING_DOCS.rawTranscript} is the original) and quote the supporting lines with speaker and timestamp.\n\n${await meetingNote(task)}`
      : `This conversation is task #${task.id} in duet-lite.`}

${isTodo(task) ? `## Keeping the action plan current
The plan must always reflect where things stand. Before every final message, update it if this exchange
changed anything: tick finished steps ("- [x]", retag **[Claude ✓]** if you did them), add steps the
conversation produced, reword or drop steps that changed, and update "waiting on" notes. When the user says
a step is done or a blocker is cleared, do whatever that unblocks right away, then update the plan. ${PLAN_FORMAT}\n\n` : ''}${proj.text}${mem.text}${rel}${followUpNote(task)}\n\n${THREAD_NOTE}\n\n${artifactNote}\n\n${policy}`,
  ];
  if (proj.contextDir && proj.contextDir !== task.cwd) args.push('--add-dir', proj.contextDir);
  if (task.meeting) args.push('--add-dir', CLEAN_SKILL_DIR); // the clean-transcript skill, read and run by path
  if (USE_CHROME) args.push('--chrome');
  if (resume && task.session) args.push('--resume', task.session);
  args.push(...EXTRA_ARGS);
  // Variadic flag: keep it last so it can't swallow other arguments.
  if (blockedTools.size) args.push('--disallowedTools', ...blockedTools);

  return new Promise((resolve) => {
    let proc;
    try {
      proc = spawn(CLAUDE_BIN, args, { cwd: task.cwd, env: childEnv({ DUET_TASK_ID: taskId, DUET_APPROVAL_ID: approval }), stdio: ['ignore', 'pipe', 'pipe'] });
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
  if (job.kind === 'approved') return sendApproved(taskId, dir, task, job, run);

  run.activity = job.kind === 'agenda' ? (job.instructions ? 'Revising the agenda…' : 'Drafting the agenda…') : job.kind === 'prep' ? 'Preparing for the meeting…' : job.kind === 'debrief' ? (job.provided || job.saved ? 'Cleaning up the transcript and summarizing…' : 'Pulling the transcript and summarizing…') : job.kind === 'lessons' ? 'Writing lessons learned…' : job.kind === 'plan' ? 'Planning…' : job.kind === 'start' ? (isTodo(task) ? 'Reviewing the TODO…' : 'Starting session…') : 'Thinking…'; broadcast();
  const prompt = await buildPrompt(dir, task, job);
  const before = await snapshotArtifacts(dir);
  const result = await invokeClaude(taskId, task, prompt, run);
  const cost = await recordRun(dir, result);
  const changed = diffArtifacts(before, await snapshotArtifacts(dir));
  // Claude's answer to a message lands in that message's thread (threads stay flat: root + replies).
  // A reply that covers several separate things can open more threads with "@@ Title" lines.
  const inThread = job.kind === 'comment' || job.kind === 'prep' || job.kind === 'debrief' || job.kind === 'agenda' ? threadRoot((await readComments(dir)), job.commentId)?.id || job.commentId : undefined;
  const sections = job.kind === 'lessons' || job.kind === 'prep' || job.kind === 'debrief' || job.kind === 'agenda' || (job.kind === 'comment' && (job.parent || job.noSplit)) || result.error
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

// ---------- approvals: Slack / Jira calls the user approves one at a time ----------
// The hook writes data/approvals/<id>.json { id, task, tool, input, reason, status, created } when Claude
// tries an approvable call. status: pending → approved (user said yes; a run is sending it) → used (the hook
// let it through) | failed (the run didn't make that exact call) ; or pending → rejected.
const approvalFile = (aid) => {
  if (!/^[a-f0-9]{4,32}$/.test(String(aid))) throw httpError(400, 'bad approval id');
  return path.join(APPROVALS, `${aid}.json`);
};
async function readApproval(aid) {
  try { return JSON.parse(await fsp.readFile(approvalFile(aid), 'utf8')); } catch (e) { if (e.status) throw e; return null; }
}
const writeApproval = (a) => writeAtomic(approvalFile(a.id), JSON.stringify(a, null, 2) + '\n');
async function taskApprovals(taskId) {
  let files = [];
  try { files = (await fsp.readdir(APPROVALS)).filter((f) => f.endsWith('.json')); } catch { return []; }
  const all = [];
  for (const f of files) {
    try { const a = JSON.parse(await fsp.readFile(path.join(APPROVALS, f), 'utf8')); if (a.task === String(taskId)) all.push(a); } catch { /* half-written */ }
  }
  // Waiting on you or in flight; settled ones only for a day, so the outcome stays visible.
  const recent = Date.now() - 86400000;
  return all.filter((a) => ['pending', 'approved'].includes(a.status) || Date.parse(a.decided || a.created) > recent)
    .sort((a, b) => (a.created < b.created ? -1 : 1));
}

async function decideApproval(taskId, aid, { decision, note = '' }) {
  const dir = await findTaskDir(taskId);
  if (!dir) throw httpError(404, 'task not found');
  const id = String(parseInt(taskId, 10));
  const a = await readApproval(aid);
  if (!a || a.task !== id) throw httpError(404, 'approval not found');
  const now = new Date().toISOString();
  if (decision === 'approve' || decision === 'retry') {
    if (!(a.status === 'pending' || (decision === 'retry' && a.status === 'failed'))) throw httpError(409, `already ${a.status}`);
    await writeApproval({ ...a, status: 'approved', decided: now, by: USER });
    enqueue(id, { kind: 'approved', approval: a.id });
  } else if (decision === 'reject') {
    if (a.status !== 'pending') throw httpError(409, `already ${a.status}`);
    await writeApproval({ ...a, status: 'rejected', decided: now, by: USER });
    const n = String(note).trim();
    const body = `Rejected approval ${a.id}: \`${a.tool}\`. Not sent.${n ? `\n\n${n}` : ''}`;
    if (n) await addComment(id, { body: `${body}\n\n(Revise the draft based on this; it will need my approval again.)` });
    else await writeComment(dir, { body, author: CLAUDE_AUTHOR, extra: { system: 'true', approval: a.id } });
  } else throw httpError(400, 'decision must be approve, retry or reject');
  return readTask(dir);
}

const approvedPrompt = (a) => `I approved this exact call in duet-lite (approval ${a.id}). Make it now, once: call the tool
\`${a.tool}\` with exactly this input, unchanged (same fields, same values, nothing added or dropped):

\`\`\`json
${JSON.stringify(a.input, null, 2)}
\`\`\`

Make no other call that sends, posts or changes anything shared. Then reply in a line or two with the outcome,
including a link to the posted message or issue if the result gives one.`;

async function sendApproved(taskId, dir, task, job, run) {
  const a = await readApproval(job.approval);
  if (!a || a.status !== 'approved') {
    return writeComment(dir, { body: `Approval ${job.approval} is ${a ? a.status : 'gone'}, so nothing was sent.`, author: CLAUDE_AUTHOR, extra: { system: 'true', error: 'true', approval: job.approval } });
  }
  run.activity = `Sending approved ${a.tool.split('__').pop()}…`; broadcast();
  const result = await invokeClaude(taskId, task, approvedPrompt(a), run, { approval: a.id });
  const cost = await recordRun(dir, result);
  const after = await readApproval(a.id);
  const used = after?.status === 'used';
  // Never leave an approval usable after its run: if the exact call didn't happen, it needs a new yes.
  if (after?.status === 'approved') await writeApproval({ ...after, status: 'failed', failedAt: new Date().toISOString() });
  const head = used ? `**Sent (approval ${a.id})** \`${a.tool}\``
    : `**Not sent (approval ${a.id})**: the run didn't make the exact approved call. Retry it from the Approvals tab, or check for a new pending approval.`;
  await writeComment(dir, { body: `${head}\n\n${stripThreadMarks(result.text || '')}`.trim(), author: CLAUDE_AUTHOR,
    extra: { error: result.error || !used ? 'true' : undefined, cost: costExtra(cost), approval: a.id } });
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
  if (!parent.claude || !parent.todo || isClosed(parent)) return;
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

// Deleting a TODO moves its folder to data/trash/tasks/ (restore by moving it back into data/tasks/).
// Claude is stopped first so a finishing run can't write into it. Its sub-TODOs stay and become top-level.
const TRASH_TASKS = path.join(DATA, 'trash', 'tasks');
async function deleteTask(ref) {
  const dir = await findTaskDir(ref);
  if (!dir) throw httpError(404, 'task not found');
  const { meta } = parseDoc(await fsp.readFile(path.join(dir, 'task.md'), 'utf8'));
  if (meta.meeting) throw httpError(400, "a meeting's conversation can't be deleted");
  const id = meta.id || String(parseInt(path.basename(dir), 10));
  if (stopRun(id)) {
    for (let i = 0; i < 50 && runs.has(id); i++) await new Promise((r) => setTimeout(r, 100));
  }
  for (const t of await listTasks()) if (t.from === id) await writeTaskMeta(path.join(DATA, t.dir), (m) => { delete m.from; });
  await fsp.mkdir(TRASH_TASKS, { recursive: true });
  await fsp.rename(dir, path.join(TRASH_TASKS, `${path.basename(dir)}-${Date.now()}`));
  lastEnv.delete(id);
  broadcast();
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

// ---------- context & memory ----------
// data/memory/context.md        "About me": who you are, your team, how you like things done. Body only; goes to every run.
// data/memory/<0001-slug>.md    one memory each. Frontmatter: id, title, kind, project, pinned, status (active | archived),
//                               author (you | claude), from (task id), reviewed (no = Claude saved it and you haven't looked)
// data/memory/settings.json     { autoSave: true }  whether Claude may save memories on its own
// Context is what you tell Claude up front; memory is what Claude (or you) learns along the way. Both ride along in the
// system prompt of every run, so editing them takes effect on the next message in any TODO.
const MEMORY = path.join(DATA, 'memory');
fs.mkdirSync(MEMORY, { recursive: true });
const CONTEXT_FILE = path.join(MEMORY, 'context.md');
const MEMORY_SETTINGS_FILE = path.join(MEMORY, 'settings.json');
const MEMORY_KINDS = ['person', 'preference', 'fact', 'process', 'lesson'];
const MEMORY_BUDGET = Number(process.env.DUET_MEMORY_BUDGET || 12000); // characters of memory sent per run
const CONTEXT_MAX = 20000;
const MEMORY_SAVE_CAP = 3; // per reply, as an instruction

async function memoryFiles() {
  try { return (await fsp.readdir(MEMORY)).filter((f) => /^\d+-.*\.md$/.test(f)).sort(); } catch { return []; }
}
async function findMemoryFile(id) {
  const num = String(parseInt(id, 10));
  const hit = (await memoryFiles()).find((f) => String(parseInt(f, 10)) === num);
  return hit ? path.join(MEMORY, hit) : null;
}
async function readMemory(file) {
  const { meta, body } = parseDoc(await fsp.readFile(file, 'utf8'));
  return {
    id: meta.id || String(parseInt(path.basename(file), 10)),
    title: meta.title || path.basename(file, '.md'),
    kind: MEMORY_KINDS.includes(meta.kind) ? meta.kind : 'fact',
    project: meta.project || null,
    pinned: meta.pinned === 'yes',
    status: meta.status === 'archived' ? 'archived' : 'active',
    author: meta.author || 'you',
    from: meta.from || null,
    reviewed: meta.reviewed !== 'no',
    created: meta.created || null, updated: meta.updated || meta.created || null,
    body,
    file: path.relative(DATA, file),
  };
}
async function listMemories() {
  const out = [];
  for (const f of await memoryFiles()) { try { out.push(await readMemory(path.join(MEMORY, f))); } catch { /* skip */ } }
  return out;
}
async function readMemorySettings() {
  return { autoSave: true, ...(await readJson(MEMORY_SETTINGS_FILE, {})) };
}
async function updateMemorySettings(patch) {
  const s = await readMemorySettings();
  if (patch.autoSave !== undefined) s.autoSave = !!patch.autoSave;
  await writeAtomic(MEMORY_SETTINGS_FILE, JSON.stringify(s, null, 2) + '\n');
  return s;
}
async function readContext() {
  try { return (await fsp.readFile(CONTEXT_FILE, 'utf8')).trim(); } catch { return ''; }
}
async function writeContext(body) {
  const text = String(body ?? '').trim();
  if (text.length > CONTEXT_MAX) throw httpError(400, `context is too long (${text.length} characters, max ${CONTEXT_MAX})`);
  await writeAtomic(CONTEXT_FILE, text ? text + '\n' : '');
  return text;
}
// Looks like a credential? Refuse to store it: memory is sent to every run and sits in plain files.
const SECRET_RE = /\b(sk-[a-z0-9_-]{16,}|xox[abprs]-[a-z0-9-]{10,}|gh[pousr]_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)|\bpassword\s*[:=]\s*\S+/i;
async function cleanMemory({ title, body, kind, project, pinned, status }, partial = false) {
  const out = {};
  if (!partial || title !== undefined) {
    out.title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!out.title) throw httpError(400, 'title is required');
  }
  if (!partial || body !== undefined) {
    out.body = String(body || '').trim();
    if (!out.body && !partial) out.body = out.title;
    if (out.body.length > 4000) throw httpError(400, 'a memory should be short: at most 4000 characters (put long material in a project context folder)');
  }
  if (SECRET_RE.test(`${out.title || ''}\n${out.body || ''}`)) throw httpError(400, 'that looks like a password or key: memories must not hold secrets');
  if (kind !== undefined) {
    if (!MEMORY_KINDS.includes(kind)) throw httpError(400, `kind must be one of ${MEMORY_KINDS.join(', ')}`);
    out.kind = kind;
  }
  if (project !== undefined) {
    if (project === null || project === '') out.project = '';
    else { const id = await projectIdFor(project); if (!id) throw httpError(400, `no project ${project}`); out.project = id; }
  }
  if (pinned !== undefined) out.pinned = !!pinned;
  if (status !== undefined) {
    if (!['active', 'archived'].includes(status)) throw httpError(400, 'status must be active or archived');
    out.status = status;
  }
  return out;
}
const normMemTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// author: "you" from the app, "claude" from a run's curl (it passes "from": <task id>).
async function createMemory(input) {
  const c = await cleanMemory(input);
  const byClaude = input.author === 'claude' || (!!input.from && input.author !== 'you');
  if (byClaude && !(await readMemorySettings()).autoSave) throw httpError(403, 'saving to memory is turned off: tell the user what you would have saved instead');
  // Same title as an active memory: treat it as an update rather than a near-duplicate.
  const existing = (await listMemories()).find((m) => m.status === 'active' && normMemTitle(m.title) === normMemTitle(c.title) && (m.project || '') === (c.project || ''));
  if (existing) return { ...(await updateMemory(existing.id, { body: c.body, kind: c.kind, author: byClaude ? 'claude' : 'you', from: input.from })), merged: true };
  const id = String((await memoryFiles()).reduce((max, f) => Math.max(max, parseInt(f, 10) || 0), 0) + 1);
  const file = path.join(MEMORY, `${id.padStart(4, '0')}-${slugify(c.title)}.md`);
  const now = new Date().toISOString();
  await writeAtomic(file, serializeDoc({
    id, title: c.title, kind: c.kind || 'fact', project: c.project || undefined, pinned: c.pinned ? 'yes' : undefined,
    status: c.status || 'active', author: byClaude ? 'claude' : 'you', from: input.from ? String(parseInt(input.from, 10)) : undefined,
    reviewed: byClaude ? 'no' : undefined, created: now, updated: now,
  }, c.body));
  return readMemory(file);
}
async function updateMemory(id, patch) {
  const file = await findMemoryFile(id);
  if (!file) throw httpError(404, 'memory not found');
  const c = await cleanMemory(patch, true);
  const { meta, body } = parseDoc(await fsp.readFile(file, 'utf8'));
  for (const k of ['title', 'kind', 'status']) if (c[k] !== undefined) meta[k] = c[k];
  if (c.project !== undefined) { if (c.project) meta.project = c.project; else delete meta.project; }
  if (c.pinned !== undefined) { if (c.pinned) meta.pinned = 'yes'; else delete meta.pinned; }
  const byClaude = patch.author === 'claude' || (!!patch.from && patch.author !== 'you');
  // Claude's edits need a fresh look from you; yours (or an explicit "reviewed") count as reviewed.
  if (byClaude) { meta.reviewed = 'no'; if (patch.from) meta.from = String(parseInt(patch.from, 10)); }
  else if (patch.reviewed !== undefined ? patch.reviewed : (c.body !== undefined || c.title !== undefined)) delete meta.reviewed;
  if (patch.reviewed === false) meta.reviewed = 'no';
  meta.updated = new Date().toISOString();
  await writeAtomic(file, serializeDoc(meta, c.body !== undefined ? c.body : body));
  return readMemory(file);
}
async function deleteMemory(id) {
  const file = await findMemoryFile(id);
  if (!file) throw httpError(404, 'memory not found');
  await fsp.rm(file, { force: true });
}

// What a run sees: your context, then the memories that apply to it (pinned first, then this project's, then the
// most recently updated), within MEMORY_BUDGET characters. Also says how to save new ones when that's on.
async function memoryNote(task = {}) {
  const [context, all, settings] = await Promise.all([readContext(), listMemories(), readMemorySettings()]);
  const keyOf = new Map((await listProjectsLite().catch(() => [])).map((p) => [p.id, p.key]));
  const applies = all.filter((m) => m.status === 'active' && (!m.project || m.project === task.project));
  const rank = (m) => (m.pinned ? 0 : m.project ? 1 : 2);
  applies.sort((a, b) => rank(a) - rank(b) || String(b.updated).localeCompare(String(a.updated)));
  const lines = []; let used = 0; const included = [];
  for (const m of applies) {
    const text = m.body.replace(/\s*\n\s*/g, ' ').slice(0, 700);
    const line = `- [#${m.id} ${m.kind}${m.project ? ` · ${keyOf.get(m.project) || `project ${m.project}`}` : ''}${m.pinned ? ' · pinned' : ''}] **${m.title}**${text && text !== m.title ? `: ${text}` : ''}`;
    if (used + line.length > MEMORY_BUDGET && lines.length) break;
    lines.push(line); used += line.length; included.push(m.id);
  }
  const left = applies.length - lines.length;
  const parts = [];
  if (context) parts.push(`## About the user (their context)\nWhat the user wants you to always know about them and how they work. Follow it.\n\n${context}`);
  if (lines.length) parts.push(`## Memory\nDurable things learned on earlier TODOs. Use them; they can go stale, so when something you find is newer, trust it and update the memory.\n\n${lines.join('\n')}${left ? `\n- … ${left} more not shown. Search them: curl -s 'http://localhost:${PORT}/api/memory?q=<words>'` : ''}`);
  if (settings.autoSave) {
    parts.push(`## Saving to memory
This is your only memory: save with the API below, never to MEMORY.md, CLAUDE.md or any memory folder of
your own (the user can't see those, and later runs don't get them). When the user asks you to remember
something, save it this way. Check the reply: it is the saved memory as JSON with an "id". If it is an
error or anything else, tell the user it wasn't saved and why.

When you learn something that will still matter on future TODOs, save it so later runs know it: who someone is and
how to work with them, a preference of the user's, a standing fact about their work (team, systems, customers,
recurring meetings), a process that worked, or a lesson from a miss. One fact per memory, short and specific.

curl -s -X POST http://localhost:${PORT}/api/memory -H 'content-type: application/json' --data-binary @- <<'JSON'
{"title": "<short name, e.g. Jane Doe (Acme buyer)>", "body": "<the fact, with dates or links where useful>", "kind": "${MEMORY_KINDS.join('|')}", "from": "${task.id || ''}"${task.project ? `, "project": "${task.project}"` : ''}}
JSON

To correct or extend a memory above, PATCH it instead of adding another: curl -s -X PATCH http://localhost:${PORT}/api/memory/<id> -H 'content-type: application/json' --data-binary @- with {"body": "…", "from": "${task.id || ''}"}.
${task.project ? 'Keep "project" only when the memory is about this project alone; drop it for things true across all work.\n' : ''}Don't save: details that only matter to this TODO (those go in the plan and artifacts), guesses, anything you
were told in confidence, passwords or keys, or sensitive personal data (health, finances, family). At most
${MEMORY_SAVE_CAP} per reply. When you save or change one, say so in your reply in one line ("Saved to memory: …").`);
  } else parts.push('Saving to memory is turned off: don\'t save memories anywhere (no memory files of your own either). If you learn something worth remembering, or the user asks you to remember something, suggest it in your reply and tell them they can add it on the Memory page or turn saving on there.');
  return { text: parts.length ? parts.join('\n\n') + '\n\n' : '', included, total: applies.length, chars: used + context.length };
}
async function memoryState(q = '') {
  const [context, settings] = await Promise.all([readContext(), readMemorySettings()]);
  let memories = await listMemories();
  const words = normMemTitle(q).split(' ').filter(Boolean);
  if (words.length) memories = memories.filter((m) => { const hay = normMemTitle(`${m.title} ${m.body} ${m.kind}`); return words.every((w) => hay.includes(w)); });
  const global = await memoryNote({});
  return { context, settings, memories, kinds: MEMORY_KINDS, budget: MEMORY_BUDGET, sent: { chars: global.chars, included: global.included.length, total: global.total } };
}

// ---------- live updates (SSE) ----------
const clients = new Set();
let pending = null;
function broadcast() {
  clearTimeout(pending);
  pending = setTimeout(() => { for (const res of clients) res.write(`data: changed\n\n`); }, 120);
}
for (const d of [TASKS, SCHEDULES, ACTIONS, PROJECTS, MEETINGS, MEMORY, APPROVALS]) {
  try { fs.watch(d, { recursive: true }, (_e, f) => { if (!f || !String(f).endsWith('.tmp')) broadcast(); }); }
  catch (e) { console.warn(`fs.watch unavailable for ${d}; live refresh is limited:`, e.message); }
}

// ---------- http ----------
function httpError(status, message) { return Object.assign(new Error(message), { status }); }

// ---------- who may call the API ----------
// The server only listens on 127.0.0.1, but that alone doesn't stop other callers:
// - Websites the user visits can send requests to localhost, and DNS rebinding can make a site's own name
//   resolve here. So every request must be addressed to us by Host, and /api calls from a browser must come
//   from our own pages (Origin, Sec-Fetch-Site). Writes must be JSON, which browsers can't send cross-site
//   without a CORS preflight we never answer.
// - Claude's runs call this API too (curl in their prompts), and a run can be steered by what it reads.
//   The app's own UI proves itself with UI_TOKEN (X-Duet-Token). Runs never get it: it's random per start,
//   kept in memory, and only handed to the Electron window or printed in the server's terminal link.
//   Without it a caller may read, and may only make the calls in RUN_API. Everything else that changes data
//   (approving a Slack/Jira call, deleting, schedules, actions, projects, settings) needs the UI.
//   New routes are UI-only by default: add one to RUN_API only if a prompt tells Claude to use it.
export const UI_TOKEN = crypto.randomBytes(24).toString('hex');
const RUN_API = [
  ['POST', /^\/api\/tasks$/], // follow-up TODOs
  ['POST', /^\/api\/tasks\/\d+\/comments$/], // notes on TODOs a meeting brought up again
  ['POST', /^\/api\/tasks\/\d+\/related$/], // link related TODOs
  ['POST', /^\/api\/memory$/], // save a memory
  ['PATCH', /^\/api\/memory\/\d+$/], // correct a memory
];
const UI_ONLY = 'Only the duet-lite app can do this. In a browser, open the link duet-lite printed when it started (…/?token=…).';

function isUi(req) {
  const t = req.headers['x-duet-token'];
  return typeof t === 'string' && t.length === UI_TOKEN.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(UI_TOKEN));
}

// Throws for requests that must be refused; returns whether the caller is the app's UI.
function guard(req, p, port) {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!hosts.includes(String(req.headers.host || '').toLowerCase())) throw httpError(403, 'unexpected Host header');
  if (!p.startsWith('/api/')) return false;
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') throw httpError(403, 'cross-site request refused');
  const origin = req.headers.origin;
  if (origin && !hosts.some((h) => origin.toLowerCase() === `http://${h}`)) throw httpError(403, 'cross-origin request refused');
  const ui = isUi(req);
  if (req.method === 'GET' || req.method === 'HEAD') return ui;
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && !/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    throw httpError(415, 'send JSON (Content-Type: application/json)');
  }
  if (!ui && !RUN_API.some(([method, re]) => method === req.method && re.test(p))) throw httpError(403, UI_ONLY);
  return ui;
}

function send(res, status, data, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 8e6) throw httpError(413, 'too large'); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw httpError(400, 'invalid JSON'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    const ui = guard(req, p, server.address().port);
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
    if (p === '/api/meetings' && req.method === 'GET') {
      const q = url.searchParams;
      return send(res, 200, await listMeetings({ from: q.get('from') || undefined, to: q.get('to') || undefined, project: q.get('project') || undefined, series: q.get('series') || undefined }));
    }
    if (p === '/api/meetings' && req.method === 'POST') return send(res, 201, await createMeeting(await readBody(req)));
    if (p === '/api/meetings/sync' && req.method === 'POST') return send(res, 202, await syncMeetings(await readBody(req)));
    if (p === '/api/meetings/sync/stop' && req.method === 'POST') return send(res, 200, { stopped: stopMeetingSync() });
    if ((m = /^\/api\/meetings\/([^/]+)\/(prep|debrief|agenda|ask)$/.exec(p)) && req.method === 'POST') {
      const b = await readBody(req);
      return send(res, 202, await meetingJob(decodeURIComponent(m[1]), m[2], { transcript: b.transcript, notes: b.notes, instructions: b.instructions, question: b.question }));
    }
    if ((m = /^\/api\/meetings\/([^/]+)\/task$/.exec(p)) && req.method === 'POST') return send(res, 200, { taskId: await ensureMeetingTask(decodeURIComponent(m[1])) });
    if ((m = /^\/api\/meetings\/([^/]+)$/.exec(p))) {
      const id = decodeURIComponent(m[1]);
      if (req.method === 'GET') return send(res, 200, await getMeeting(id));
      if (req.method === 'PATCH') { const b = await readBody(req); return send(res, 200, await setMeetingProject(id, { project: b.project, series: !!b.series })); }
      if (req.method === 'DELETE') { await deleteMeeting(id); return send(res, 200, { deleted: true }); }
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
    if (p === '/api/memory' && req.method === 'GET') return send(res, 200, await memoryState(url.searchParams.get('q') || ''));
    // Who wrote a memory decides whether it needs review and whether auto-save may be skipped: set by the caller, never by the body.
    if (p === '/api/memory' && req.method === 'POST') return send(res, 201, await createMemory({ ...(await readBody(req)), author: ui ? 'you' : 'claude' }));
    if (p === '/api/memory/context' && req.method === 'PUT') return send(res, 200, { context: await writeContext((await readBody(req)).body) });
    if (p === '/api/memory/settings' && req.method === 'PATCH') return send(res, 200, await updateMemorySettings(await readBody(req)));
    if (p === '/api/memory/preview' && req.method === 'GET') {
      // Exactly what a run gets: for a TODO (its project's memories too) or, without one, for a TODO outside any project.
      const id = url.searchParams.get('task');
      let task = {};
      if (id) { const dir = await findTaskDir(id); if (!dir) throw httpError(404, 'task not found'); task = await readTask(dir, false); }
      else if (url.searchParams.get('project')) task = { project: await projectIdFor(url.searchParams.get('project')) };
      const n = await memoryNote(task);
      return send(res, 200, { text: n.text, included: n.included, total: n.total, chars: n.text.length });
    }
    if ((m = /^\/api\/memory\/(\d+)$/.exec(p))) {
      if (req.method === 'GET') { const f = await findMemoryFile(m[1]); if (!f) throw httpError(404, 'memory not found'); return send(res, 200, await readMemory(f)); }
      if (req.method === 'PATCH') return send(res, 200, await updateMemory(m[1], { ...(await readBody(req)), author: ui ? 'you' : 'claude' }));
      if (req.method === 'DELETE') { await deleteMemory(m[1]); return send(res, 200, { deleted: true }); }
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
      // A run can't pick the working folder of the TODOs it adds, or mark them as yours to skip the follow-up limit.
      return send(res, 201, await createTask({ title: b.title, body: b.body, status: b.status, cwd: ui ? b.cwd : undefined, claude: b.claude, from: b.from, project: b.project, manual: ui && !!b.manual, again: !!b.again, related: b.related }));
    }

    if ((m = /^\/api\/tasks\/([^/]+)$/.exec(p))) {
      if (req.method === 'GET') {
        const dir = await findTaskDir(m[1]);
        if (!dir) throw httpError(404, 'task not found');
        return send(res, 200, await readTask(dir));
      }
      if (req.method === 'PATCH') return send(res, 200, await updateTask(m[1], await readBody(req)));
      if (req.method === 'DELETE') { await deleteTask(m[1]); return send(res, 200, { deleted: true }); }
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/related$/.exec(p)) && req.method === 'POST') {
      const { id } = await readBody(req);
      if (!id) throw httpError(400, 'id of the TODO to link is required');
      return send(res, 200, await linkTasks(m[1], String(id).replace(/^#/, '')));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/related\/([^/]+)$/.exec(p)) && req.method === 'DELETE') {
      return send(res, 200, await linkTasks(m[1], m[2], false));
    }
    if ((m = /^\/api\/tasks\/([^/]+)\/comments$/.exec(p)) && req.method === 'POST') {
      const b = await readBody(req);
      // A note from a meeting debrief about a TODO you already had: link that meeting to it.
      if (b.meeting) await addMention(m[1], String(b.meeting));
      // The author is whoever is calling: you from the app, Claude from a run. A run's note still asks Claude to
      // work on that TODO unless it says "claude": false.
      return send(res, 201, await addComment(m[1], { body: b.body, parent: b.parent, author: ui ? undefined : CLAUDE_AUTHOR, fromRun: !ui, doc: b.doc, anchor: b.anchor, quote: b.quote, item: !!b.item, claude: b.claude === false ? false : undefined }));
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
    if ((m = /^\/api\/tasks\/([^/]+)\/approvals\/([a-f0-9]+)$/.exec(p)) && req.method === 'POST') {
      return send(res, 200, await decideApproval(m[1], m[2], await readBody(req)));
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
    console.log(`browser   → http://localhost:${port}/?token=${UI_TOKEN}  (this link lets a browser approve, delete and change settings)`);
    console.log(`data dir  → ${DATA}`);
    console.log(`claude    → ${CLAUDE_BIN} (permission mode: ${PERMISSION_MODE}, chrome: ${USE_CHROME}, default cwd: ${DEFAULT_CWD})`);
    console.log(`policy    → ${POLICY_FILE} + hooks/drafts-only.js (sends blocked, drafts allowed; Slack/Jira only with your approval each time)`);
    resolve(port);
  });
});
// Plain `node server.js`: fail loudly on a port clash.
if (!process.versions.electron) ready.catch((e) => { console.error(e.message); process.exit(1); });
