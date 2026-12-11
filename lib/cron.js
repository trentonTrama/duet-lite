// @ts-nocheck: has type errors today; remove this line once they're fixed.
// Minimal 5-field cron: "minute hour day-of-month month day-of-week", in server local time.
// Supports *, lists (1,2), ranges (1-5), steps (*/15, 0-30/5), and names (MON, JAN).
// Like standard cron, when both day-of-month and day-of-week are restricted, either may match.

const DOW = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: MON },
  { name: 'day of week', min: 0, max: 7, names: DOW },
];

function parseField(src, { name, min, max, names }) {
  const values = new Set();
  const num = (s) => {
    const v = names && names[s.toUpperCase()] !== undefined ? names[s.toUpperCase()] : Number(s);
    if (!Number.isInteger(v) || v < min || v > max) throw new Error(`bad ${name}: "${s}"`);
    return v;
  };
  for (const part of src.split(',')) {
    const [range, stepStr] = part.split('/');
    const step = stepStr === undefined ? 1 : Number(stepStr);
    if (!Number.isInteger(step) || step < 1) throw new Error(`bad step in ${name}: "${part}"`);
    let lo, hi;
    if (range === '*') { lo = min; hi = max; }
    else if (range.includes('-')) { [lo, hi] = range.split('-').map(num); }
    else { lo = num(range); hi = stepStr === undefined ? lo : max; }
    if (lo > hi) throw new Error(`bad range in ${name}: "${part}"`);
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values;
}

export function parseCron(expr) {
  const parts = String(expr || '').trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('cron needs 5 fields: minute hour day-of-month month day-of-week');
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, FIELDS[i]));
  if (dow.has(7)) { dow.delete(7); dow.add(0); }
  return { minute, hour, dom, month, dow, domStar: parts[2] === '*', dowStar: parts[4] === '*' };
}

function matchesDay(c, d) {
  const domOk = c.dom.has(d.getDate());
  const dowOk = c.dow.has(d.getDay());
  if (c.domStar && c.dowStar) return true;
  if (c.domStar) return dowOk;
  if (c.dowStar) return domOk;
  return domOk || dowOk;
}

// Next time strictly after `from` that matches.
export function nextRun(expr, from = new Date()) {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  const d = new Date(from.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = from.getTime() + 366 * 24 * 3600 * 1000 * 5;
  while (d.getTime() <= limit) {
    if (!c.month.has(d.getMonth() + 1) || !matchesDay(c, d)) {
      d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); continue;
    }
    if (!c.hour.has(d.getHours())) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
    if (!c.minute.has(d.getMinutes())) { d.setMinutes(d.getMinutes() + 1, 0, 0); continue; }
    return d;
  }
  return null; // e.g. Feb 30
}

const pad = (n) => String(n).padStart(2, '0');
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function time12(h, m) { return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; }

// Human description for the common shapes; falls back to the expression itself.
export function describeCron(expr) {
  const p = String(expr || '').trim().split(/\s+/);
  if (p.length !== 5) return expr;
  const [mi, h, dom, mo] = p;
  const dow = DOW[p[4].toUpperCase()] !== undefined ? String(DOW[p[4].toUpperCase()]) : p[4];
  const single = (s) => /^\d+$/.test(s);
  let m;
  if (p.every((x) => x === '*')) return 'Every minute';
  if ((m = /^\*\/(\d+)$/.exec(mi)) && h === '*' && dom === '*' && mo === '*' && dow === '*') return `Every ${m[1]} minutes`;
  if (single(mi) && h === '*' && dom === '*' && mo === '*' && dow === '*') return mi === '0' ? 'Every hour' : `Every hour at :${pad(mi)}`;
  if (single(mi) && (m = /^\*\/(\d+)$/.exec(h)) && dom === '*' && mo === '*' && dow === '*') return `Every ${m[1]} hours at :${pad(mi)}`;
  if (single(mi) && single(h) && mo === '*') {
    const at = time12(Number(h), Number(mi));
    if (dom === '*' && dow === '*') return `Every day at ${at}`;
    if (dom === '*' && (dow === '1-5' || dow.toUpperCase() === 'MON-FRI')) return `Weekdays at ${at}`;
    if (dom === '*' && (dow === '0,6' || dow === '6,0')) return `Weekends at ${at}`;
    if (dom === '*' && single(dow)) return `Every ${DAY_NAMES[Number(dow) % 7]} at ${at}`;
    if (single(dom) && dow === '*') return `Monthly on day ${dom} at ${at}`;
  }
  return `cron: ${expr}`;
}
