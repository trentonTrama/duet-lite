// The backend's live events, followed from the app itself rather than the window, as today: started
// at login the window never opens, and the Dock and notifications must keep up all the same.
// Reading them needs no token, so the token stays with the window.

/** One message on the stream: its event name, such as `changed` or `run`, and its data. */
export interface StreamMessage {
  type: string;
  data: string;
}

export interface FollowOptions {
  /** Each message, as it comes. */
  message(message: StreamMessage): void;
  /** Each time the stream (re)opens: what was missed while it was down is worth reading again. */
  open?(): void;
  /** How long to wait before trying again once it drops. */
  retryMs?: number;
  /**
   * How long silence means it's dead. The server writes a keep-alive every 30 seconds, but a
   * connection left half-open, as after the Mac sleeps, neither closes nor errors.
   */
  idleMs?: number;
}

/** Splits what has arrived into whole messages, and returns what's left of a message still coming. */
export function parseMessages(buffer: string, message: (message: StreamMessage) => void): string {
  const blocks = buffer.replace(/\r\n?/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    let type = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      // A line starting with a colon is the server's keep-alive comment.
      const field = /^([^:]+): ?(.*)$/.exec(line);
      if (field?.[1] === 'event') type = field[2] ?? type;
      else if (field?.[1] === 'data') data.push(field[2] ?? '');
    }
    if (data.length > 0) message({ type, data: data.join('\n') });
  }
  return rest;
}

/** Follows `${url}/api/events` until stopped, trying again whenever it drops. Returns how to stop. */
export function followEvents(url: string, options: FollowOptions): () => void {
  const { retryMs = 2000, idleMs = 75_000 } = options;
  let stopped = false;
  let controller = new AbortController();
  let retry: ReturnType<typeof setTimeout> | undefined;
  const connect = async () => {
    const current = new AbortController();
    controller = current;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        current.abort();
      }, idleMs);
    };
    try {
      alive();
      const response = await fetch(`${url}/api/events`, {
        headers: { accept: 'text/event-stream' },
        signal: current.signal,
      });
      if (response.ok && response.body) {
        options.open?.();
        const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          alive();
          buffer = parseMessages(buffer + decoder.decode(value, { stream: true }), (message) => {
            options.message(message);
          });
        }
      }
    } catch {
      // The backend restarting, stopping with the app, or silent too long: try again, unless stopped.
    }
    clearTimeout(idle);
    if (!stopped) retry = setTimeout(() => void connect(), retryMs);
  };
  void connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    controller.abort();
  };
}
