// Live events: GET /api/events, on a real socket, since a stream that stays open can't be read through inject().
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, expect, test } from 'vitest';
import { zServerEvent } from '@duet-lite/contract/zod';
import { changed, Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { testDatabase } from './database.ts';

const { config, db } = await testDatabase();
const tokens = new Tokens();
const events = new Events({ heartbeatMs: 50 });
const app = await buildServer(config, db, { tokens, events });
await app.listen({ host: '127.0.0.1', port: 0 });
const { port } = app.server.address() as AddressInfo;
afterAll(() => app.close());

/** An open stream, read one message at a time. Comments, such as the keep-alive, are messages too. */
async function openStream() {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    // The guard expects the port in the config: the request goes to the real one, but says the expected host.
    const headers = { host: `localhost:${config.port}` };
    httpRequest({ host: '127.0.0.1', port, path: '/api/events', headers }, resolve)
      .on('error', reject)
      .end();
  });
  const messages: string[] = [];
  const waiting: ((message: string) => void)[] = [];
  let buffer = '';
  response.setEncoding('utf8');
  response.on('data', (chunk: string) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const message = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const next = waiting.shift();
      if (next) next(message);
      else messages.push(message);
    }
  });
  const nextMessage = () =>
    new Promise<string>((resolve) => {
      const message = messages.shift();
      if (message === undefined) waiting.push(resolve);
      else resolve(message);
    });
  /** The next event, skipping comments. */
  const nextEvent = async () => {
    for (;;) {
      const message = await nextMessage();
      if (message.startsWith(':')) continue;
      const [name, data] = message.split('\n');
      const event = zServerEvent.parse(JSON.parse(data?.replace(/^data: /, '') ?? ''));
      expect(name).toBe(`event: ${event.type}`);
      return event;
    }
  };
  return { response, nextMessage, nextEvent, close: () => response.destroy() };
}

const settingsEvent = changed({ change: 'updated', resource: 'settings', id: null });
const projectEvent = (id: number) => changed({ change: 'created', resource: 'project', id });

test('streams to anyone on this computer, without a token, starting with a comment', async () => {
  const stream = await openStream();
  expect(stream.response.statusCode).toBe(200);
  expect(stream.response.headers['content-type']).toBe('text/event-stream; charset=utf-8');
  expect(stream.response.headers['cache-control']).toBe('no-store');
  expect(await stream.nextMessage()).toBe(': connected');
  stream.close();
});

test('refuses another host, like every request', async () => {
  const response = await app.inject({ url: '/api/events', headers: { host: 'evil.example' } });
  expect(response.statusCode).toBe(403);
});

test('tells every open stream when the settings are saved, once they are', async () => {
  const [first, second] = await Promise.all([openStream(), openStream()]);
  const saved = await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    headers: { host: `localhost:${config.port}`, 'x-duet-token': tokens.app },
    payload: { aboutMe: 'I plan the choir tour.' },
  });
  expect(saved.statusCode).toBe(200);
  for (const stream of [first, second]) {
    expect(await stream.nextEvent()).toEqual(settingsEvent);
    stream.close();
  }
  expect(await db.settings.findUnique({ where: { id: 1 } })).toMatchObject({
    aboutMe: 'I plan the choir tour.',
  });
});

test('sends nothing for a change until it is saved', async () => {
  const stream = await openStream();
  let finishSaving = () => {};
  const slow = events.afterSave(
    () => new Promise<void>((resolve) => (finishSaving = resolve)),
    () => [projectEvent(1)],
  );
  // Saved after the slow one started, so it arrives first: the slow one's event waits for its save.
  await events.afterSave(
    () => Promise.resolve(),
    () => [projectEvent(2)],
  );
  expect(await stream.nextEvent()).toEqual(projectEvent(2));
  finishSaving();
  await slow;
  expect(await stream.nextEvent()).toEqual(projectEvent(1));
  stream.close();
});

test('sends nothing for a change that fails to save, and passes the failure on', async () => {
  const stream = await openStream();
  const failed = events.afterSave(
    () => Promise.reject(new Error('The disk is full.')),
    () => [projectEvent(3)],
  );
  await expect(failed).rejects.toThrow('The disk is full.');
  await events.afterSave(
    () => Promise.resolve(),
    () => [projectEvent(4)],
  );
  expect(await stream.nextEvent()).toEqual(projectEvent(4));
  stream.close();
});

test('sends what it can for a saved change, and still answers, if describing it fails', async () => {
  const stream = await openStream();
  const saved = await events.afterSave(
    () => Promise.resolve('saved'),
    () => {
      throw new Error('No such field.');
    },
  );
  expect(saved).toBe('saved');
  await events.afterSave(
    () => Promise.resolve(),
    () => [projectEvent(5)],
  );
  expect(await stream.nextEvent()).toEqual(projectEvent(5));
  stream.close();
});

test('stops sending to a stream once the app goes away', async () => {
  const stream = await openStream();
  expect(await stream.nextMessage()).toBe(': connected');
  stream.close();
  // Its keep-alive and the next event must not write to it: that would be an unhandled error.
  await new Promise((resolve) => setTimeout(resolve, 120));
  await events.afterSave(
    () => Promise.resolve(),
    () => [projectEvent(6)],
  );
});

test('keeps a quiet stream open with a comment line', async () => {
  const stream = await openStream();
  expect(await stream.nextMessage()).toBe(': connected');
  expect(await stream.nextMessage()).toBe(': keep-alive');
  stream.close();
});

test('ends open streams when the server closes, so closing doesn’t wait for them', async () => {
  const other = await buildServer(config, db, { tokens });
  await other.listen({ host: '127.0.0.1', port: 0 });
  const otherPort = (other.server.address() as AddressInfo).port;
  const response = await new Promise<IncomingMessage>((resolve) => {
    const headers = { host: `localhost:${config.port}` };
    httpRequest(
      { host: '127.0.0.1', port: otherPort, path: '/api/events', headers },
      resolve,
    ).end();
  });
  response.resume();
  const ended = new Promise<void>((resolve) => response.on('end', resolve));
  await other.close();
  await ended;
});
