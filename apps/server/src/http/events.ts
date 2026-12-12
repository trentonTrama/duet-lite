// Live events (GET /api/events): what changed, as it's saved, so the app never has to poll.
import type { ServerResponse } from 'node:http';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ChangedEvent, ServerEvent } from '@duet-lite/contract/types';

/** The spec's keep-alive: a comment line this often, so nothing between closes a quiet stream. */
const HEARTBEAT_MS = 30_000;
/** A stream this far behind is dropped rather than held in memory. The app reconnects and reads again. */
const MAX_BUFFERED = 1024 * 1024;

/** A ChangedEvent without its `type`, and with nothing it doesn't belong to left out. */
export type Change = Pick<ChangedEvent, 'change' | 'resource' | 'id'> &
  Partial<Pick<ChangedEvent, 'taskId' | 'meetingId' | 'conversationId'>>;

export class Events {
  /** Each open stream, with its keep-alive timer. */
  private readonly streams = new Map<ServerResponse, NodeJS.Timeout>();
  private readonly heartbeatMs: number;

  constructor({ heartbeatMs = HEARTBEAT_MS } = {}) {
    this.heartbeatMs = heartbeatMs;
  }

  /**
   * Saves, then tells the app: the only way to send an event, so none goes out for a change that isn't saved, or
   * that failed. `save` must be the whole change, a transaction included: an event sent inside one could be for a
   * change that rolls back.
   */
  async afterSave<T>(save: () => Promise<T>, eventsOf: (saved: T) => ServerEvent[]): Promise<T> {
    const saved = await save();
    // The change is saved: failing to describe it mustn't fail the request, or the caller would retry it.
    try {
      for (const event of eventsOf(saved)) this.send(event);
    } catch (error) {
      process.stderr.write(`Couldn't send the events for a saved change: ${String(error)}\n`);
    }
    return saved;
  }

  /** The handler for GET /api/events. */
  readonly stream = (_request: FastifyRequest, reply: FastifyReply): void => {
    // The stream stays open, so Fastify mustn't end it; this answers on the raw response.
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    response.write(': connected\n\n');
    const heartbeat = setInterval(() => {
      this.write(response, ': keep-alive\n\n');
    }, this.heartbeatMs);
    this.streams.set(response, heartbeat);
    // The response's own close: it fires when the app goes away, however the connection ends.
    response.on('close', () => {
      this.drop(response);
    });
    // A write to a stream that just went away fails here, not as an unhandled error that stops the server.
    response.on('error', () => {
      this.drop(response);
    });
  };

  /** Ends every stream, so the server can close: it waits for open connections. */
  close(): void {
    for (const response of [...this.streams.keys()]) {
      this.drop(response);
      response.end();
    }
  }

  private drop(response: ServerResponse): void {
    clearInterval(this.streams.get(response));
    this.streams.delete(response);
  }

  private send(event: ServerEvent): void {
    const message = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const response of [...this.streams.keys()]) this.write(response, message);
  }

  // Never throws: the change is already saved, and its request must still get its answer.
  private write(response: ServerResponse, text: string): void {
    if (!response.writable || response.writableLength > MAX_BUFFERED) {
      this.drop(response);
      response.destroy();
      return;
    }
    try {
      response.write(text);
    } catch {
      this.drop(response);
    }
  }
}

/** A `changed` event, with the ids it doesn't belong to set to null, as the spec requires. */
export function changed(change: Change): ChangedEvent {
  return { type: 'changed', taskId: null, meetingId: null, conversationId: null, ...change };
}
