import type { RouteHandlerMethod } from 'fastify';
import { expect, test } from 'vitest';
import { notBuilt, resolveHandlers, type Handlers } from '../src/http/handlers.ts';
import { operationsOf, readSpec } from '../src/http/spec.ts';
import { NOT_BUILT_TAGS, routes } from '../src/routes.ts';
import { loadConfig } from '../src/config.ts';
import type { Database } from '../src/db/database.ts';
import { Events } from '../src/http/events.ts';
import type { RunQueue } from '../src/runner/runner.ts';

const operations = [
  { operationId: 'getHealth', tag: 'app' },
  { operationId: 'getAppInfo', tag: 'app' },
  { operationId: 'listTasks', tag: 'tasks' },
];
const handler = (() => undefined) as unknown as RouteHandlerMethod;
const asHandlers = (value: Record<string, unknown>) => value as Handlers;

test('every operation in the spec has a handler or is marked as not built', () => {
  const resolved = resolveHandlers(
    operationsOf(readSpec()),
    // Building the handlers doesn't touch the database.
    routes(loadConfig({}), {} as Database, new Events(), {} as RunQueue),
    NOT_BUILT_TAGS,
  );
  expect(resolved.size).toBe(operationsOf(readSpec()).length);
});

test('pairs handlers with operations, and answers the rest as not built', () => {
  const resolved = resolveHandlers(
    operations,
    asHandlers({ getHealth: handler, getAppInfo: notBuilt }),
    ['tasks'],
  );
  expect(resolved.get('getHealth')).toBe(handler);
  expect(resolved.get('getAppInfo')).not.toBe(handler);
  expect(resolved.get('listTasks')).toBe(resolved.get('getAppInfo'));
});

test('refuses to start when an operation has no handler', () => {
  expect(() => resolveHandlers(operations, asHandlers({ getHealth: handler }), ['tasks'])).toThrow(
    /getAppInfo \(app\) has no handler/,
  );
});

test("refuses a handler for an operation the spec doesn't have", () => {
  const handlers = asHandlers({ getHealth: handler, getAppInfo: handler, getWeather: handler });
  expect(() => resolveHandlers(operations, handlers, ['tasks'])).toThrow(
    /getWeather has a handler but isn't/,
  );
});

test('refuses a tag marked as not built that has handlers', () => {
  const handlers = asHandlers({ getHealth: handler, getAppInfo: handler, listTasks: handler });
  expect(() => resolveHandlers(operations, handlers, ['tasks'])).toThrow(/take "tasks" off/);
});

test('refuses a tag marked as not built that the spec has no operations for', () => {
  const handlers = asHandlers({ getHealth: handler, getAppInfo: handler });
  expect(() => resolveHandlers(operations, handlers, ['tasks', 'weather'])).toThrow(
    /"weather" is marked/,
  );
});
