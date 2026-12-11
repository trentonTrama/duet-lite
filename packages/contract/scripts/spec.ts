// Reads the API spec, for the scripts that generate things from it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const SPEC_FILE = path.join(ROOT, 'postman/specs/duet-lite-api.yaml');

export type Schema = Record<string, unknown>;
type Media = Record<string, { schema?: Schema; example?: unknown }>;
type Response = { description: string; content?: Media };
type Ref = { $ref: string };
type Parameter = {
  name: string;
  in: 'path' | 'query';
  required?: boolean;
  description?: string;
  example?: unknown;
};
type Caller = 'any' | 'ui' | 'run' | 'hook';

type RawOperation = {
  operationId: string;
  tags: [string];
  summary: string;
  description?: string;
  'x-duet-caller': Caller;
  security: Record<string, string[]>[];
  parameters?: (Parameter | Ref)[];
  requestBody?: { content: Media };
  responses: Record<string, Response | Ref>;
};

export type Operation = Omit<RawOperation, 'parameters' | 'responses' | 'tags'> & {
  method: string;
  path: string;
  tag: string;
  parameters: Parameter[];
  responses: [status: number, Response][];
};

export type Spec = {
  tags: { name: string; description: string }[];
  paths: Record<string, Record<string, RawOperation>>;
  components: Record<string, Record<string, unknown>> & { schemas: Record<string, Schema> };
};

export function readSpec(): Spec {
  return parse(readFileSync(SPEC_FILE, 'utf8')) as Spec;
}

export function operationsOf(spec: Spec): Operation[] {
  const resolve = <T extends object>(value: T | Ref): T => {
    if (!('$ref' in value)) return value;
    const [, , group, name] = value.$ref.split('/');
    const found = group && name ? spec.components[group]?.[name] : undefined;
    if (!found) throw new Error(`The spec has no ${value.$ref}`);
    return found as T;
  };
  return Object.entries(spec.paths).flatMap(([url, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({
      ...operation,
      method: method.toUpperCase(),
      path: url,
      tag: operation.tags[0],
      parameters: (operation.parameters ?? []).map((p) => resolve(p)),
      responses: Object.entries(operation.responses).map(
        ([status, response]): [number, Response] => [Number(status), resolve(response)],
      ),
    })),
  );
}
