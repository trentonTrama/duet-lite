// Five-field cron, "minute hour day-of-month month day-of-week", in the server's local time: the old app's
// (lib/cron.js), typed. `*`, lists (1,2), ranges (1-5), steps (*/15, 0-30/5) and names (MON, JAN). As in standard
// cron, when both day-of-month and day-of-week are restricted, either may match.

interface Cron {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  isDomAny: boolean;
  isDowAny: boolean;
}

interface Field {
  name: string;
  min: number;
  max: number;
  names?: Record<string, number>;
}

const DOW: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const MONTHS: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};
const FIELDS: Field[] = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: MONTHS },
  { name: 'day of week', min: 0, max: 7, names: DOW },
];
/** How far ahead to look for the next time. Five years covers 29 February. */
const LOOK_AHEAD_MS = 5 * 366 * 24 * 3600 * 1000;

function parseField(source: string, { name, min, max, names }: Field): Set<number> {
  const values = new Set<number>();
  const number = (text: string): number => {
    const value = names?.[text.toUpperCase()] ?? (/^\d+$/.test(text) ? Number(text) : NaN);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`The ${name} can’t be “${text}”.`);
    }
    return value;
  };
  for (const part of source.split(',')) {
    const [range = '', stepText, extra] = part.split('/');
    const step = stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : 0;
    if (extra !== undefined || step < 1) throw new Error(`The step in “${part}” isn’t right.`);
    let low: number;
    let high: number;
    if (range === '*') [low, high] = [min, max];
    else if (range.includes('-')) {
      const [from = '', to = '', more] = range.split('-');
      if (more !== undefined) throw new Error(`The range “${part}” isn’t right.`);
      [low, high] = [number(from), number(to)];
    } else {
      low = number(range);
      high = stepText === undefined ? low : max;
    }
    if (low > high) throw new Error(`The range “${part}” runs backwards.`);
    for (let value = low; value <= high; value += step) values.add(value);
  }
  return values;
}

/** Throws, saying what's wrong, if it isn't five valid fields. */
function parseCron(expression: string): Cron {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(
      'A schedule needs five fields: minute, hour, day of month, month, day of week.',
    );
  }
  const [minute, hour, dom, month, dow] = FIELDS.map((field, i) =>
    parseField(parts[i] ?? '', field),
  ) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>];
  // Sunday is 0 or 7.
  if (dow.delete(7)) dow.add(0);
  return { minute, hour, dom, month, dow, isDomAny: parts[2] === '*', isDowAny: parts[4] === '*' };
}

function matchesDay(cron: Cron, date: Date): boolean {
  const isDom = cron.dom.has(date.getDate());
  const isDow = cron.dow.has(date.getDay());
  if (cron.isDomAny && cron.isDowAny) return true;
  if (cron.isDomAny) return isDow;
  if (cron.isDowAny) return isDom;
  return isDom || isDow;
}

/** The next time strictly after `from` that matches, or null if it never does, such as 30 February. */
function nextRun(cron: Cron, from: Date): Date | null {
  const date = new Date(from.getTime());
  date.setSeconds(0, 0);
  date.setMinutes(date.getMinutes() + 1);
  const limit = from.getTime() + LOOK_AHEAD_MS;
  while (date.getTime() <= limit) {
    if (!cron.month.has(date.getMonth() + 1) || !matchesDay(cron, date)) {
      date.setDate(date.getDate() + 1);
      date.setHours(0, 0, 0, 0);
    } else if (!cron.hour.has(date.getHours())) {
      const wanted = date.getHours() + 1;
      date.setHours(wanted, 0, 0, 0);
      // Daylight saving skipped the hour it wanted, as 2:30 is on the spring-forward day: run as soon as
      // that hour is over, as cron does, rather than not at all that day.
      if (wanted < 24 && date.getHours() !== wanted && cron.hour.has(wanted)) return date;
    } else if (!cron.minute.has(date.getMinutes())) {
      date.setMinutes(date.getMinutes() + 1, 0, 0);
    } else {
      return date;
    }
  }
  return null;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: string | number) => String(n).padStart(2, '0');
const time12 = (hour: number, minute: number) =>
  `${((hour + 11) % 12) + 1}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;

/** In words, for the shapes people use; anything else is described as the expression itself. */
export function describeCron(expression: string): string {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return expression;
  const [minute = '', hour = '', dom = '', month = '', dowText = ''] = parts;
  const dow =
    DOW[dowText.toUpperCase()] === undefined ? dowText : String(DOW[dowText.toUpperCase()]);
  const isNumber = (text: string) => /^\d+$/.test(text);
  const isAnyDay = dom === '*' && month === '*' && dow === '*';
  let match: RegExpExecArray | null;
  if (parts.every((part) => part === '*')) return 'Every minute';
  if ((match = /^\*\/(\d+)$/.exec(minute)) && hour === '*' && isAnyDay) {
    return `Every ${match[1]} minutes`;
  }
  if (isNumber(minute) && hour === '*' && isAnyDay) {
    return minute === '0' ? 'Every hour' : `Every hour at :${pad(minute)}`;
  }
  if (isNumber(minute) && (match = /^\*\/(\d+)$/.exec(hour)) && isAnyDay) {
    return `Every ${match[1]} hours at :${pad(minute)}`;
  }
  if (isNumber(minute) && isNumber(hour) && month === '*') {
    const at = time12(Number(hour), Number(minute));
    if (dom === '*' && dow === '*') return `Every day at ${at}`;
    if (dom === '*' && (dow === '1-5' || dow.toUpperCase() === 'MON-FRI'))
      return `Every weekday at ${at}`;
    if (dom === '*' && (dow === '0,6' || dow === '6,0')) return `Every weekend day at ${at}`;
    if (dom === '*' && isNumber(dow)) return `Every ${DAY_NAMES[Number(dow) % 7]} at ${at}`;
    if (isNumber(dom) && dow === '*') return `Every month on day ${dom} at ${at}`;
  }
  return `cron: ${expression.trim()}`;
}

/** Whether it can run, and when next. Never throws: an expression that makes no sense says why instead. */
export function readCron(
  expression: string,
  from: Date,
  count = 1,
): { error: string | null; description: string | null; next: Date[] } {
  let cron: Cron;
  try {
    cron = parseCron(expression);
  } catch (error) {
    return { error: (error as Error).message, description: null, next: [] };
  }
  const next: Date[] = [];
  for (let at: Date | null = from; next.length < count;) {
    at = nextRun(cron, at);
    if (!at) break;
    next.push(at);
  }
  if (next.length === 0) {
    return { error: 'That never happens, such as 30 February.', description: null, next };
  }
  return { error: null, description: describeCron(expression), next };
}
