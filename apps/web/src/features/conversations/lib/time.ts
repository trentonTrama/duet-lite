/**
 * When something last happened, short enough for a list row: the time if it was today, else the
 * day and month. Times and dates are labels, so they show in uppercase mono.
 */
export function shortWhen(iso: string, now = new Date()): string {
  const when = new Date(iso);
  if (when.toDateString() === now.toDateString())
    return when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase();
}
