// Dates as the calendar shows them: weeks start on Monday, in the user's own time zone.

/** Midnight on the Monday of the week `date` is in. */
export function weekStart(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** `2026-12-07`, the day in the user's time zone. How a week is written in the address. */
export function ymd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day `2026-12-07` names, or null if it names none. */
export function parseYmd(text: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export const sameDay = (a: Date, b: Date) => ymd(a) === ymd(b);

/** `10:00`, on the 24-hour clock the design system's mono labels use. */
export const time = (date: Date) =>
  date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** `Tue 15 Dec`. */
export const day = (date: Date) =>
  date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

/** `7 Dec – 13 Dec`, the week the calendar shows. */
export const weekRange = (start: Date) => {
  const short = (date: Date) => date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return `${short(start)} – ${short(addDays(start, 6))}`;
};

const DAY = 86_400_000;

const relative = new Intl.RelativeTimeFormat([], { numeric: 'auto' });

/** `3 hours ago`, `in 2 days`: how far `date` is from `now`. */
export function fromNow(date: Date, now = new Date()): string {
  const seconds = (date.getTime() - now.getTime()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', DAY / 1000],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, size] of units)
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  return 'just now';
}
