import type { Run } from '@duet-lite/contract/types';

type Listener = (run: Run) => void;
const listeners = new Set<Listener>();

/**
 * Hears each run the live stream reports (`useLiveUpdates`), such as one that just finished, for
 * what reacts to runs rather than to saved data. Returns how to stop.
 */
export function onRun(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Passes a run from the stream to whatever is listening. */
export function announceRun(run: Run): void {
  for (const listener of listeners) listener(run);
}
