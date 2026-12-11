// The API spec, read at startup: Fastify routes and validates requests from it, so the server can't drift from it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { CALLER_RULES, type CallerRule } from './guard.ts';
import type { SpecOperation } from './handlers.ts';

const SPEC_FILE = path.resolve(import.meta.dirname, '../../../../postman/specs/duet-lite-api.yaml');

interface Spec {
  paths: Record<string, Record<string, unknown>>;
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

export function readSpec(): Spec {
  return parse(readFileSync(SPEC_FILE, 'utf8')) as Spec;
}

interface RawOperation {
  operationId: string;
  tags: [string];
  'x-duet-caller'?: unknown;
}

// A path can also hold `parameters` or `summary`, which aren't operations.
const rawOperations = (spec: Spec): RawOperation[] =>
  Object.values(spec.paths).flatMap((methods) =>
    Object.entries(methods)
      .filter(([key]) => METHODS.includes(key))
      .map(([, operation]) => operation as RawOperation),
  );

export function operationsOf(spec: Spec): SpecOperation[] {
  return rawOperations(spec).map(({ operationId, tags }) => ({ operationId, tag: tags[0] }));
}

/** Who may call each operation. Throws if one doesn't say, so no operation is ever left open by mistake. */
export function callerRulesOf(spec: Spec): Map<string, CallerRule> {
  const rules = new Map<string, CallerRule>();
  for (const { operationId, 'x-duet-caller': rule } of rawOperations(spec)) {
    if (!CALLER_RULES.includes(rule as CallerRule)) {
      throw new Error(
        `${operationId} needs an x-duet-caller of ${CALLER_RULES.join(', ')}, not ${String(rule)}.`,
      );
    }
    rules.set(operationId, rule as CallerRule);
  }
  return rules;
}
