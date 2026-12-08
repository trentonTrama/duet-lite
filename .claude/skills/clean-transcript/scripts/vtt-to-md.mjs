#!/usr/bin/env node
// Convert a WebVTT caption file into a readable Markdown transcript.
//
//   node vtt-to-md.mjs <input.vtt> [-o out.md] [--gap 30] [--no-timestamps] [--title "Meeting"]
//
// - Drops the WEBVTT header, NOTE/STYLE/REGION blocks, cue ids and cue settings.
// - Reads speakers from <v Name> tags (Teams, Meet, YouTube) or "Name: text" prefixes (Zoom).
// - Strips inline markup (<c>, <b>, <i>, <u>, <lang>, <00:00:01.000>) and decodes HTML entities.
// - Removes rolling-caption overlap (auto captions that repeat the previous line).
// - Merges consecutive cues from one speaker into one turn, starting a new paragraph
//   when the same speaker pauses longer than --gap seconds.
// No dependencies. Writes to stdout unless -o is given.

import fs from 'node:fs';

const args = process.argv.slice(2);
let input, output, gap = 30, timestamps = true, title;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-o' || a === '--out') output = args[++i];
  else if (a === '--gap') gap = Number(args[++i]);
  else if (a === '--no-timestamps') timestamps = false;
  else if (a === '--title') title = args[++i];
  else if (a === '-h' || a === '--help') { usage(0); }
  else if (!input) input = a;
  else usage(1);
}
if (!input) usage(1);

function usage(code) {
  console.error('usage: vtt-to-md.mjs <input.vtt> [-o out.md] [--gap seconds] [--no-timestamps] [--title "Title"]');
  process.exit(code);
}

const raw = fs.readFileSync(input, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');

// ---- parse cues ----
const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})/;
const toSec = (s) => {
  const m = s.match(TIME);
  if (!m) return NaN;
  return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
};
const fmt = (sec) => {
  const t = Math.floor(sec);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);

const cues = [];
for (const block of raw.split(/\n{2,}/)) {
  const lines = block.split('\n').filter((l) => l.trim() !== '');
  if (!lines.length) continue;
  if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
  const ti = lines.findIndex((l) => l.includes('-->'));
  if (ti === -1) continue;
  const [startStr, rest] = lines[ti].split('-->');
  const start = toSec(startStr), end = toSec(rest);
  let speaker = null;
  const parts = [];
  for (const line of lines.slice(ti + 1)) {
    let l = line;
    const v = l.match(/<v(?:\.[^\s>]+)?\s+([^>]+)>/);
    if (v) speaker = v[1].trim();
    l = l.replace(/<\d{2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '') // karaoke timestamps
      .replace(/<\/?[a-z]+(?:\.[^\s>]*)?(?:\s[^>]*)?>/gi, '') // v, c, b, i, u, lang, ruby, rt
      .trim();
    if (l) parts.push(decode(l));
  }
  let text = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (!speaker) {
    // Zoom style: "Jane Doe: text". Keep the prefix short so sentences with colons aren't misread.
    const m = text.match(/^([^:]{1,60}?):\s+(.*)$/);
    if (m && !/[.?!,]/.test(m[1]) && m[1].split(/\s+/).length <= 5) { speaker = m[1].trim(); text = m[2]; }
  }
  if (!text) continue;
  cues.push({ start, end, speaker, text });
}

// ---- merge into turns ----
const words = (s) => s.split(/\s+/);
// Longest run of words at the end of `prev` that repeats at the start of `next` (rolling captions).
function overlap(prev, next) {
  const a = words(prev.toLowerCase()), b = words(next.toLowerCase());
  for (let n = Math.min(a.length, b.length); n > 0; n--) {
    if (a.slice(-n).join(' ') === b.slice(0, n).join(' ')) return n;
  }
  return 0;
}

const turns = [];
let lastSpeaker;
for (const c of cues) {
  const speaker = c.speaker ?? lastSpeaker ?? null;
  lastSpeaker = speaker;
  const cur = turns[turns.length - 1];
  if (cur && cur.speaker === speaker) {
    const para = cur.paras[cur.paras.length - 1];
    if (para.text === c.text || para.text.endsWith(c.text)) { cur.end = c.end; continue; }
    const n = overlap(para.text, c.text);
    const add = words(c.text).slice(n).join(' ');
    if (!add) { cur.end = c.end; continue; }
    if (c.start - cur.end > gap) cur.paras.push({ start: c.start, text: add });
    else para.text += ' ' + add;
    cur.end = c.end;
  } else {
    turns.push({ speaker, start: c.start, end: c.end, paras: [{ start: c.start, text: c.text }] });
  }
}

// ---- render ----
const out = [];
if (title) out.push(`# ${title}`, '');
const speakers = [...new Set(turns.map((t) => t.speaker).filter(Boolean))];
if (speakers.length) out.push(`Speakers: ${speakers.join(', ')}`, '');
for (const t of turns) {
  t.paras.forEach((p, i) => {
    const ts = timestamps ? `[${fmt(p.start)}] ` : '';
    const who = i === 0 && t.speaker ? `${t.speaker}:` : '';
    const head = (ts + who).trim();
    out.push(head ? `**${head}** ${p.text}` : p.text, '');
  });
}
const md = out.join('\n').trimEnd() + '\n';
if (output) fs.writeFileSync(output, md);
else process.stdout.write(md);
console.error(`${cues.length} cues -> ${turns.length} turns, ${speakers.length} speakers`);
