// The API spec, read at startup: Fastify routes and validates requests from it, so the server can't drift from it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import type { SpecOperation } from './handlers.ts';

const SPEC_FILE = path.resolve(import.meta.dirname, '../../../../postman/specs/duet-lite-api.yaml');

interface Spec {
  paths: Record<string, Record<string, { operationId: string; tags: [string] }>>;
}

export function readSpec(): Spec {
  return parse(readFileSync(SPEC_FILE, 'utf8')) as Spec;
}

export function operationsOf(spec: Spec): SpecOperation[] {
  return Object.values(spec.paths).flatMap((methods) =>
    Object.values(methods).map(({ operationId, tags }) => ({ operationId, tag: tags[0] })),
  );
}
