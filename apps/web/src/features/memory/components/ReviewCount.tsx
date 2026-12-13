import { listMemoriesOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { toReview } from '../kinds.ts';

/**
 * Beside Memory in the sidebar, as today: how many memories Claude saved that you haven't looked
 * at yet. Nothing when there are none.
 */
export function ReviewCount() {
  const memories = useQuery(listMemoriesOptions());
  const count = toReview(memories.data ?? []).length;
  if (count === 0) return null;
  return (
    <>
      <span
        aria-hidden
        title={`${String(count)} saved by Claude to review`}
        className="ml-1 text-xs tabular-nums"
      >
        {count}
      </span>
      <span className="sr-only">({count} to review)</span>
    </>
  );
}
