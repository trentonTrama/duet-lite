const name = 'duet-lite';

/**
 * Shows how many TODOs and meetings have something new in the page's title, as today, such as
 * "(2) duet-lite". The desktop app puts the same count on the Dock itself
 * (apps/desktop/src/unread.ts), since its window may not be open.
 */
export function showUnread(count: number): void {
  document.title = count > 0 ? `(${String(count)}) ${name}` : name;
}
