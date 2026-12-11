import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { SAMPLE_EVENTS, startEvents } from '../scripts/mock-events.ts';

let server: Server | undefined;
afterEach(async () => {
  if (!server) return;
  server.close();
  server.closeAllConnections();
  await once(server, 'close');
  server = undefined;
});

const start = async (everyMs: number) => {
  server = await startEvents(0, everyMs);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

async function readUntil(response: Response, wanted: string[]): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of response.body ?? []) {
    text += decoder.decode(chunk as Uint8Array, { stream: true });
    if (wanted.every((part) => text.includes(part))) break;
  }
  return text;
}

test('streams every sample event', async () => {
  const response = await fetch(`${await start(5)}/api/events`);
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  const wanted = SAMPLE_EVENTS.map(
    (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}`,
  );
  await readUntil(response, wanted); // or the test times out
});

test('sends an event on request', async () => {
  const url = await start(60_000);
  const response = await fetch(`${url}/api/events`);
  const event = { type: 'changed', resource: 'task', id: '12', taskId: 12 };
  const sent = await fetch(`${url}/send`, { method: 'POST', body: JSON.stringify(event) });
  expect(sent.status).toBe(204);
  await readUntil(response, [`event: changed\ndata: ${JSON.stringify(event)}`]);
});
