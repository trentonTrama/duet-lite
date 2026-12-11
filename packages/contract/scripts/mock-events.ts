// Stands in for GET /api/events, which Postman's mock can't do: it doesn't stream.
// Sends a sample event every few seconds. To send a particular one:
//   curl localhost:4011/send -d '{"type":"changed","change":"updated","resource":"task","id":12,"taskId":12,"meetingId":null,"conversationId":null}'
import { createServer, type Server, type ServerResponse } from 'node:http';
import { operationsOf, readSpec } from './spec.ts';

// The spec's own example, so it can't drift from the rest of the sample data.
const run = operationsOf(readSpec())
  .find((o) => o.operationId === 'getRun')
  ?.responses.find(([status]) => status === 200)?.[1].content?.['application/json']
  ?.example as object;

export const SAMPLE_EVENTS = [
  { type: 'run', run },
  { type: 'run', run: { ...run, activity: 'Writing…' } },
  {
    type: 'changed',
    change: 'created',
    resource: 'message',
    id: 103,
    taskId: null,
    meetingId: null,
    conversationId: 5,
  },
  {
    type: 'run',
    run: { ...run, status: 'done', activity: null, finishedAt: '2026-12-11T09:40:00Z' },
  },
];

export async function startEvents(port: number, everyMs = 5000): Promise<Server> {
  const clients = new Set<ServerResponse>();
  const send = (event: { type: string }) => {
    for (const client of clients)
      client.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };

  let next = 0;
  const timer = setInterval(() => {
    const event = SAMPLE_EVENTS[next++ % SAMPLE_EVENTS.length];
    if (event) send(event);
  }, everyMs);

  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/api/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      response.write(': connected\n\n');
      clients.add(response);
      request.on('close', () => clients.delete(response));
    } else if (request.method === 'POST' && request.url === '/send') {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        try {
          send(JSON.parse(body) as { type: string });
          response.writeHead(204).end();
        } catch {
          response.writeHead(400).end('Send one event as JSON.\n');
        }
      });
    } else response.writeHead(404).end();
  });
  server.on('close', () => {
    clearInterval(timer);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
