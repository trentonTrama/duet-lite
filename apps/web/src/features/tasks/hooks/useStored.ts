import { useCallback, useState } from 'react';

/**
 * State kept in this browser between visits, as today's app keeps the sidebar's project filter and
 * folded parents. A value that can't be read, or storage that's off, falls back to `initial`.
 */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved === null ? initial : (JSON.parse(saved) as T);
    } catch {
      return initial;
    }
  });
  const store = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Private mode or full: it's still kept until the page reloads.
      }
    },
    [key],
  );
  return [value, store] as const;
}
