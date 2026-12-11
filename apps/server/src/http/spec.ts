// The API spec, read at startup: Fastify routes and validates requests from it, so the server can't drift from it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import type { SpecOperation } from './handlers.ts';

const SPEC_FILE = path.resolve(import.meta.dirname, '../../../../postman/specs/duet-lite-api.yaml');

interface Spec {
  paths: Record<string, Record<string, unknown>>;
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

export function readSpec(): Spec {
  return parse(readFileSync(SPEC_FILE, 'utf8')) as Spec;
}

export function operationsOf(spec: Spec): SpecOperation[] {
  // A path can also hold `parameters` or `summary`, which aren't operations.
  return Object.values(spec.paths).flatMap((methods) =>
    Object.entries(methods)
      .filter(([key]) => METHODS.includes(key))
      .map(([, operation]) => {
        const { operationId, tags } = operation as { operationId: string; tags: [string] };
        return { operationId, tag: tags[0] };
      }),
  );
}
