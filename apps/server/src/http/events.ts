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
  private readonly streams = new Set<ServerResponse>();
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
    for (const event of eventsOf(saved)) this.send(event);
    return saved;
  }

  /** The handler for GET /api/events. */
  readonly stream = (request: FastifyRequest, reply: FastifyReply): void => {
    // The stream stays open, so Fastify mustn't end it; this answers on the raw response.
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    response.write(': connected\n\n');
    this.streams.add(response);
    const heartbeat = setInterval(() => {
      this.write(response, ': keep-alive\n\n');
    }, this.heartbeatMs);
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      this.streams.delete(response);
    });
  };

  /** Ends every stream, so the server can close: it waits for open connections. */
  close(): void {
    for (const response of this.streams) response.end();
    this.streams.clear();
  }

  private send(event: ServerEvent): void {
    const message = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const response of this.streams) this.write(response, message);
  }

  // Never throws: the change is already saved, and its request must still get its answer.
  private write(response: ServerResponse, text: string): void {
    if (response.writableLength > MAX_BUFFERED) {
      response.destroy();
      this.streams.delete(response);
      return;
    }
    try {
      response.write(text);
    } catch {
      this.streams.delete(response);
    }
  }
}

/** A `changed` event, with the ids it doesn't belong to set to null, as the spec requires. */
export function changed(change: Change): ChangedEvent {
  return { type: 'changed', taskId: null, meetingId: null, conversationId: null, ...change };
}
