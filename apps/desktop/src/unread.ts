// The unread count on the Dock and beside the menu-bar icon, as today: how many TODOs and meetings
// have something new. The page's title shows the same count (apps/web/src/platform/unread.ts).

const unreadIn = (list: unknown): number =>
  Array.isArray(list)
    ? list.filter((item: unknown) => (item as { isUnread?: unknown } | null)?.isUnread === true)
        .length
    : 0;

/** Reads the count from the backend at `url`. Rejects if either list can't be read. */
export async function countUnread(url: string): Promise<number> {
  const lists = await Promise.all(
    ['/api/tasks', '/api/meetings'].map(async (path) => {
      const response = await fetch(`${url}${path}`, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`${path}: ${String(response.status)}`);
      const list: unknown = await response.json();
      return list;
    }),
  );
  return lists.reduce<number>((sum, list) => sum + unreadIn(list), 0);
}

/**
 * Returns a function that reads the count again and shows it. Asked on every change, it waits for
 * them to settle first, so a burst of changes reads it once.
 */
export function unreadBadge(url: string, show: (count: number) => void, waitMs = 300) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // A backend that's restarting can't say: the next change asks again.
      countUnread(url).then(show, () => undefined);
    }, waitMs);
  };
}
