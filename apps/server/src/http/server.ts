import Fastify, { type FastifyInstance } from 'fastify';
import openapiGlue from 'fastify-openapi-glue';
import type { Config } from '../config.ts';
import { NOT_BUILT_TAGS, routes } from '../routes.ts';
import { answerFrameworkError, registerErrorHandlers } from './errors.ts';
import { resolveHandlers } from './handlers.ts';
import { operationsOf, readSpec } from './spec.ts';

/** The spec's limit for any request. */
const BODY_LIMIT = 8 * 1024 * 1024;

export async function buildServer(
  config: Config,
  { logger = false } = {},
): Promise<FastifyInstance> {
  const spec = readSpec();
  // Before Fastify starts, so a missing handler stops the server instead of failing one request later.
  const handlers = resolveHandlers(operationsOf(spec), routes(config), NOT_BUILT_TAGS);

  const app = Fastify({ logger, bodyLimit: BODY_LIMIT, frameworkErrors: answerFrameworkError });
  // Fastify reads text/plain bodies too. The API takes JSON only, so anything else gets 415: a text/plain POST is
  // also what another website's form can send without asking first.
  app.removeContentTypeParser('text/plain');
  registerErrorHandlers(app);
  await app.register(openapiGlue, {
    specification: spec,
    operationResolver: (operationId: string) => {
      const handler = handlers.get(operationId);
      if (!handler) throw new Error(`No handler for ${operationId}`);
      return handler;
    },
  });
  return app;
}
