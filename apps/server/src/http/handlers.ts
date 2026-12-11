// Which handler answers each operation in the spec. Every operation must have one, or be marked as not built, so
// nothing in the contract can be forgotten: the server refuses to start instead.
import type { RouteHandlerMethod } from 'fastify';
import type { RouteHandlers } from '@duet-lite/contract/fastify';
import { ApiError } from './errors.ts';

/** Answers with `501 not_built` until the operation's workstream builds it. */
export const notBuilt: unique symbol = Symbol('not built');

export type Handlers = { [Id in keyof RouteHandlers]?: RouteHandlers[Id] | typeof notBuilt };

export interface SpecOperation {
  operationId: string;
  tag: string;
}

const answerNotBuilt: RouteHandlerMethod = () => {
  throw new ApiError(501, 'not_built', 'That isn’t built yet.');
};

/**
 * Pairs each operation with its handler. `notBuiltTags` are whole tags no module answers yet. Throws if an operation
 * has no handler, a handler has no operation, or a tag marked as not built has handlers.
 */
export function resolveHandlers(
  operations: SpecOperation[],
  handlers: Handlers,
  notBuiltTags: readonly string[],
): Map<string, RouteHandlerMethod> {
  const problems: string[] = [];
  const known = new Set(operations.map((operation) => operation.operationId));
  for (const id of Object.keys(handlers)) {
    if (!known.has(id)) problems.push(`${id} has a handler but isn't in the spec.`);
  }

  const tags = new Set(operations.map((operation) => operation.tag));
  for (const tag of notBuiltTags) {
    if (!tags.has(tag))
      problems.push(`"${tag}" is marked as not built, but the spec has no such tag.`);
  }

  const resolved = new Map<string, RouteHandlerMethod>();
  for (const { operationId, tag } of operations) {
    const handler = (handlers as Record<string, RouteHandlerMethod | typeof notBuilt | undefined>)[
      operationId
    ];
    const isTagNotBuilt = notBuiltTags.includes(tag);
    if (handler && isTagNotBuilt) {
      problems.push(
        `${operationId} has a handler, so take "${tag}" off the tags that aren't built.`,
      );
    } else if (handler === notBuilt || (!handler && isTagNotBuilt)) {
      resolved.set(operationId, answerNotBuilt);
    } else if (!handler) {
      problems.push(`${operationId} (${tag}) has no handler. Write one, or mark it notBuilt.`);
    } else {
      resolved.set(operationId, handler);
    }
  }

  if (problems.length > 0)
    throw new Error(`The handlers don't match the spec:\n${problems.join('\n')}`);
  return resolved;
}
