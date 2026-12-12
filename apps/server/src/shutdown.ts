// Stopping cleanly: the desktop app stops the server when it quits, and a stop mid-write mustn't lose a save.

interface Closes {
  /** Stops taking requests, ends the event streams and waits for requests already started. */
  close(): Promise<unknown>;
}
interface Disconnects {
  $disconnect(): Promise<unknown>;
}

export interface StopOptions {
  app: Closes;
  db: Disconnects;
  /** Ends the process. A code of 0 means it stopped cleanly. */
  exit: (code: number) => void;
  /** Says why it's stopping, or why it couldn't stop cleanly. */
  say: (message: string) => void;
  /** How long a request in flight may hold the stop up. Past it the process ends anyway, as a failure. */
  graceMs?: number;
}

/** Returns `stop`: call it as often as you like, it closes the server and the database once, then exits. */
export function stopper({ app, db, exit, say, graceMs = 10_000 }: StopOptions) {
  let stopping = false;
  return async function stop(reason: string): Promise<void> {
    // A second Ctrl-C while the first is waiting: the user wants out now.
    if (stopping) {
      say(`${reason} again: stopping now.`);
      exit(1);
      return;
    }
    stopping = true;
    say(`${reason}: stopping.`);
    // unref: a stop that finishes in time mustn't then wait for this timer.
    const timer = setTimeout(() => {
      say(`Still busy after ${graceMs / 1000} s: stopping anyway.`);
      exit(1);
    }, graceMs).unref();
    try {
      // The server first, so nothing new reaches the database while it closes.
      await app.close();
      await db.$disconnect();
      exit(0);
    } catch (error) {
      say(`Couldn't stop cleanly: ${error instanceof Error ? error.message : String(error)}`);
      exit(1);
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Stops on the signals a terminal or the desktop app sends, and, if asked, when standard input closes: the
 * desktop app's end of that pipe closes however it ends, even if it crashes, so no server is left holding the port.
 */
export function stopWhenAsked(
  stop: (reason: string) => Promise<void>,
  { exitWithStdin }: { exitWithStdin: boolean },
  proc: NodeJS.Process = process,
): void {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    proc.on(signal, () => void stop(`Got ${signal}`));
  }
  if (exitWithStdin) {
    proc.stdin.on('end', () => void stop('Standard input closed')).resume();
  }
}
