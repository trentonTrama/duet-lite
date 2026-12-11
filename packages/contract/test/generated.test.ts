// A quick check that the generated code works, through the names other packages import it by.
import { getTask, streamEvents, type GetTaskResponse } from '@duet-lite/contract';
import { createClient } from '@duet-lite/contract/client';
import { getTaskOptions } from '@duet-lite/contract/react-query';
import { zTaskCreate, zTaskDetail } from '@duet-lite/contract/zod';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { startEvents } from '../scripts/mock-events.ts';
import { operationsOf, readSpec } from '../scripts/spec.ts';

const example = operationsOf(readSpec())
  .find((o) => o.operationId === 'getTask')
  ?.responses.find(([status]) => status === 200)?.[1].content?.['application/json']
  ?.example as GetTaskResponse;

test('the client calls the right address', async () => {
  let called = '';
  const client = createClient({
    baseUrl: 'http://localhost:4010',
    fetch: (request) => {
      called = (request as Request).url;
      return Promise.resolve(Response.json(example));
    },
  });
  const { data } = await getTask({ client, path: { taskId: 12 } });
  expect(called).toBe('http://localhost:4010/api/tasks/12');
  expect(data?.title).toBe(example.title);
});

test('the validators accept what the spec allows and refuse the rest', () => {
  expect(zTaskDetail.safeParse(example).success).toBe(true);
  expect(zTaskDetail.safeParse({ ...example, status: 'nearly' }).success).toBe(false);
  expect(zTaskCreate.safeParse({ title: 'Book the venue' }).success).toBe(true);
  expect(zTaskCreate.safeParse({ title: 12 }).success).toBe(false);
});

test('there are TanStack Query options for reads', () => {
  const options = getTaskOptions({ path: { taskId: 12 } });
  expect(JSON.stringify(options.queryKey)).toContain('getTask');
});

test('the client follows live events', async () => {
  const server = await startEvents(0, 5);
  const { port } = server.address() as AddressInfo;
  const { stream } = await streamEvents({
    client: createClient({ baseUrl: `http://127.0.0.1:${port}` }),
  });
  for await (const event of stream) {
    expect(event).toHaveProperty('type');
    break;
  }
  server.close();
  server.closeAllConnections();
});
