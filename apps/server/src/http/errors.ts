// Every failure leaves the server in the spec's `Error` shape, whatever threw it, so the app has one thing to read.
import type { FastifyError, FastifyInstance, FastifyReply } from 'fastify';
import type { Error as ErrorBody } from '@duet-lite/contract/types';

type Code = ErrorBody['error']['code'];

/** Throw this from a handler to answer with a status and a message the user can see. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: Code;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: Code, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function body(code: Code, message: string, details: Record<string, unknown> = {}): ErrorBody {
  return { error: { code, message, details } };
}

// Fastify's own errors, by code. Their messages are written for developers, so the user gets ours instead.
const FASTIFY_ERRORS: Record<string, [status: number, code: Code, message: string]> = {
  FST_ERR_CTP_BODY_TOO_LARGE: [413, 'too_large', 'That is too big. The limit is 8 MB.'],
  FST_ERR_CTP_INVALID_MEDIA_TYPE: [415, 'not_json', 'Send this as JSON.'],
  FST_ERR_CTP_INVALID_JSON_BODY: [400, 'bad_request', 'That is not valid JSON.'],
  FST_ERR_CTP_EMPTY_JSON_BODY: [400, 'bad_request', 'That needs a JSON body.'],
};

/** For `frameworkErrors`: failures before routing, such as a URL that can't be decoded. */
export function answerFrameworkError(
  _error: FastifyError,
  _request: unknown,
  reply: FastifyReply,
): void {
  reply.status(400).send(body('bad_request', 'That address is not valid.'));
}

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | ApiError, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.status).send(body(error.code, error.message, error.details));
    }
    if ('validation' in error && error.validation) {
      // Validation messages name the field and the rule ("body/title must NOT have fewer than 1 characters"),
      // which is what someone fixing the request needs.
      return reply
        .status(400)
        .send(body('bad_request', error.message, { problems: error.validation }));
    }
    const known = 'code' in error ? FASTIFY_ERRORS[error.code] : undefined;
    if (known) {
      const [status, code, message] = known;
      return reply.status(status).send(body(code, message));
    }
    // Other client mistakes Fastify catches, such as a bad Content-Length. Its message is for developers.
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.status(400).send(body('bad_request', 'Something in the request is wrong.'));
    }
    // Anything else is a bug. Its message may hold paths or data, so it goes to the log, not the caller.
    request.log.error(error);
    return reply.status(500).send(body('internal', 'Something went wrong in duet-lite.'));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send(body('not_found', 'There is nothing at that address.')),
  );
}
