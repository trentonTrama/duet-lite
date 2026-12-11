// Who may call the API. Protected: a human reviews every change (CLAUDE.md).
//
// The server only listens on 127.0.0.1, but that alone doesn't stop other callers:
// - A website the user visits can send requests to localhost, and DNS rebinding can point the site's own name
//   here. So every request must name us in `Host`, and a browser's call must come from our own page (`Origin`,
//   `Sec-Fetch-Site`). Writes must be JSON, which another site can't send without a CORS preflight we never answer.
// - Claude's runs call the API too, and a run can be steered by what it reads. So each operation says who may
//   call it (`x-duet-caller` in the spec), and the caller is known from its token alone, never from the body.
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from 'fastify';
import { ApiError } from './errors.ts';
import type { Tokens } from './tokens.ts';

type Caller = { kind: 'app' } | { kind: 'run'; runId: number } | { kind: 'anyone' };

export const CALLER_RULES = ['any', 'ui', 'run', 'hook'] as const;
export type CallerRule = (typeof CALLER_RULES)[number];

declare module 'fastify' {
  interface FastifyRequest {
    /** Who is calling, from their token. Use this for who wrote something, never the request body. */
    caller: Caller;
  }
}

const WRITES = ['POST', 'PUT', 'PATCH'];

export interface GuardOptions {
  port: number;
  /** One more page allowed to call, in development only: Vite's. */
  devOrigin: string | null;
  tokens: Tokens;
}

export function registerGuard(
  app: FastifyInstance,
  { port, devOrigin, tokens }: GuardOptions,
): void {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const origins = [...hosts.map((host) => `http://${host}`), ...(devOrigin ? [devOrigin] : [])];

  // Set for every request by the hook below; Fastify wants a placeholder first.
  app.decorateRequest('caller', null as never);
  // At the root, so it runs before every route, and before the 404 for addresses that aren't one.
  app.addHook('onRequest', (request, _reply, done) => {
    done(refusal(request));
  });

  function refusal(request: FastifyRequest): ApiError | undefined {
    if (!hosts.includes((request.headers.host ?? '').toLowerCase())) {
      return forbidden('That request wasn’t addressed to duet-lite.');
    }
    const site = request.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') {
      return forbidden('Another website can’t use duet-lite.');
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !origins.includes(origin.toLowerCase())) {
      return forbidden('Another website can’t use duet-lite.');
    }
    // A write with nothing in it, such as starting a run, has no type to check. Another site sending one is
    // still refused above: browsers always send Origin on a cross-site POST, PUT or PATCH.
    if (
      WRITES.includes(request.method) &&
      hasBody(request) &&
      !isJson(request.headers['content-type'])
    ) {
      return new ApiError(415, 'not_json', 'Send this as JSON.');
    }
    request.caller = callerOf(request, tokens);
    return undefined;
  }
}

/** The route's own check, from its `x-duet-caller`. */
export function requireCaller(rule: CallerRule): onRequestHookHandler {
  return (request, _reply, done) => {
    const { caller } = request;
    const allowed =
      rule === 'any' ||
      (rule === 'ui' && caller.kind === 'app') ||
      (rule === 'run' && caller.kind !== 'anyone') ||
      // Only a run's own hook asks about its tool calls.
      (rule === 'hook' && caller.kind === 'run');
    const message =
      rule === 'ui'
        ? 'Only the duet-lite app can do this.'
        : 'This needs the token of a running Claude run.';
    done(allowed ? undefined : forbidden(message));
  };
}

function callerOf(request: FastifyRequest, tokens: Tokens): Caller {
  const appToken = request.headers['x-duet-token'];
  if (typeof appToken === 'string' && tokens.isApp(appToken)) return { kind: 'app' };
  const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
  const runId = bearer === undefined ? undefined : tokens.runOf(bearer);
  if (runId !== undefined) return { kind: 'run', runId };
  // A wrong or ended token counts as none: the caller may still do what anyone may.
  return { kind: 'anyone' };
}

function hasBody(request: FastifyRequest): boolean {
  const length = request.headers['content-length'];
  return (
    request.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0')
  );
}

function isJson(contentType: string | undefined): boolean {
  return /^application\/json\s*(;|$)/i.test(contentType ?? '');
}

function forbidden(message: string): ApiError {
  return new ApiError(403, 'forbidden', message);
}
