/** A file's size as today's app shows it: `720 B`, `5.1 KB`, `2.3 MB`. */
export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** How long ago, in words: `3 days ago`, `just now`. */
export function formatAgo(iso: string, now = Date.now()) {
  const seconds = Math.round((now - Date.parse(iso)) / 1000);
  const words = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [unit, size] of units)
    if (Math.abs(seconds) >= size) return words.format(-Math.trunc(seconds / size), unit);
  return 'just now';
}

/** How long until, as today's schedule list says it: `in 5m`, `in 3h`, `in 2d`, or `due now`. */
export function formatUntil(iso: string, now = Date.now()) {
  const seconds = (Date.parse(iso) - now) / 1000;
  if (seconds <= 0) return 'due now';
  if (seconds < 60) return 'in under a minute';
  if (seconds < 3600) return `in ${Math.round(seconds / 60)}m`;
  if (seconds < 86_400) return `in ${Math.round(seconds / 3600)}h`;
  return `in ${Math.round(seconds / 86_400)}d`;
}

/** A moment, in the user's own time: `Mon, Dec 14, 9:00 AM`. */
export function formatWhen(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
