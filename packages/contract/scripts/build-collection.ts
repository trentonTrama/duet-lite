// Writes the Postman collection from the spec: a request, examples and tests for every operation.
// `--check` writes nothing, and fails if the collection is out of date.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { STATUS_CODES } from 'node:http';
import path from 'node:path';
import { stringify } from 'yaml';
import { ROOT, operationsOf, readSpec, type Operation, type Schema, type Spec } from './spec.ts';

const FOLDER = path.join(ROOT, 'postman/collections/duet-lite-api');

// The app's token works wherever a run's does, so only the hook's own call needs a run's.
const AUTH: Record<Operation['x-duet-caller'], Record<string, string>> = {
  any: {},
  ui: { 'X-Duet-Token': '{{appToken}}' },
  run: { 'X-Duet-Token': '{{appToken}}' },
  hook: { Authorization: 'Bearer {{runToken}}' },
};

// What a JSON Schema validator needs: the schema, plus every schema it points to.
function standalone(spec: Spec, schema: Schema): Schema {
  const definitions: Record<string, unknown> = {};
  const convert = (value: unknown, isPropertyMap = false): unknown => {
    if (Array.isArray(value)) return value.map((item) => convert(item));
    if (value === null || typeof value !== 'object') return value;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (!isPropertyMap && ['description', 'default', 'readOnly', 'discriminator'].includes(key))
        continue;
      if (key === '$ref' && typeof inner === 'string') {
        const name = inner.split('/').at(-1) ?? '';
        if (!(name in definitions)) {
          definitions[name] = true; // so a schema that points to itself doesn't loop
          definitions[name] = convert(spec.components.schemas[name]);
        }
        out.$ref = `#/definitions/${name}`;
      } else out[key] = convert(inner, !isPropertyMap && key === 'properties');
    }
    return out;
  };
  const converted = convert(schema) as Schema;
  return { ...converted, definitions };
}

function testScript(spec: Spec, operation: Operation): string {
  const success = operation.responses.find(([status]) => status < 300);
  if (!success) throw new Error(`${operation.operationId} has no success response`);
  const [status, { content }] = success;
  const lines = [`pm.test('Status is ${status}', () => pm.response.to.have.status(${status}));`];
  const schema = content?.['application/json']?.schema;
  if (schema)
    lines.push(
      "pm.test('Body matches the spec', () => {",
      `  pm.response.to.have.jsonSchema(${JSON.stringify(standalone(spec, schema))});`,
      '});',
    );
  return lines.join('\n');
}

function requestOf(operation: Operation) {
  const query = operation.parameters.filter((p) => p.in === 'query' && p.example !== undefined);
  const search = query.map((p) => `${p.name}=${String(p.example)}`).join('&');
  const body = operation.requestBody?.content['application/json']?.example;
  const variables = operation.parameters.filter((p) => p.in === 'path');
  return {
    url: `{{baseUrl}}${operation.path.replaceAll(/\{(\w+)\}/g, ':$1')}${search && `?${search}`}`,
    method: operation.method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...AUTH[operation['x-duet-caller']],
    },
    // Postman warns unless these match the URL.
    ...(query.length > 0 && {
      queryParams: query.map((p) => ({
        key: p.name,
        value: String(p.example),
        disabled: false,
        description: p.description ?? '',
      })),
    }),
    ...(variables.length > 0 && {
      pathVariables: variables.map((p) => ({
        key: p.name,
        value: String(p.example),
        disabled: false,
        description: p.description ?? '',
      })),
    }),
    ...(body !== undefined && {
      body: { type: 'json', content: JSON.stringify(body, null, 2) },
    }),
  };
}

function examplesOf(operation: Operation): [name: string, example: object][] {
  return operation.responses.map(([status, response], i) => {
    const [media, content] = Object.entries(response.content ?? {})[0] ?? [];
    const example = content?.example;
    return [
      `${status} ${response.description.replaceAll('/', ' or ')}`,
      {
        $kind: 'http-example',
        request: requestOf(operation),
        response: {
          statusCode: status,
          statusText: STATUS_CODES[status] ?? '',
          headers: media ? { 'Content-Type': media } : {},
          body:
            example === undefined
              ? { type: 'text', content: '' }
              : typeof example === 'string'
                ? { type: 'text', content: example }
                : { type: 'json', content: JSON.stringify(example, null, 2) },
        },
        order: (i + 1) * 1000,
      },
    ];
  });
}

function build(spec: Spec): Map<string, string> {
  const files = new Map<string, string>();
  const add = (name: string, content: object) =>
    // Postman reads YAML 1.1, where an unquoted date isn't a string.
    files.set(
      name,
      stringify(content, { version: '1.1', lineWidth: 0, aliasDuplicateObjects: false }),
    );
  add('.resources/definition.yaml', {
    $kind: 'collection',
    description: 'Generated from the spec by `npm run contract`. Change the spec instead.',
    variables: { baseUrl: 'http://localhost:4010', appToken: 'mock', runToken: 'mock' },
  });
  const operations = operationsOf(spec);
  spec.tags.forEach((tag, tagIndex) => {
    // Postman can't test a stream that never ends.
    const inTag = operations.filter(
      (o) => o.tag === tag.name && !o.responses.some(([, r]) => r.content?.['text/event-stream']),
    );
    if (inTag.length === 0) return;
    add(`${tag.name}/.resources/definition.yaml`, {
      $kind: 'collection',
      description: tag.description,
      order: (tagIndex + 1) * 1000,
    });
    // Deletes go last, so they don't remove what another request needs.
    inTag.sort((a, b) => Number(a.method === 'DELETE') - Number(b.method === 'DELETE'));
    inTag.forEach((operation, i) => {
      const id = operation.operationId;
      add(`${tag.name}/${id}.request.yaml`, {
        $kind: 'http-request',
        description: [operation.summary, operation.description].filter(Boolean).join('\n\n'),
        ...requestOf(operation),
        scripts: [
          {
            type: 'afterResponse',
            language: 'text/javascript',
            code: testScript(spec, operation),
          },
        ],
        examples: `./.resources/${id}.resources/examples`,
        order: (i + 1) * 1000,
      });
      for (const [name, example] of examplesOf(operation))
        add(`${tag.name}/.resources/${id}.resources/examples/${name}.example.yaml`, example);
    });
  });
  return files;
}

function readExisting(): Map<string, string> {
  try {
    return new Map(
      readdirSync(FOLDER, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .map((file) => [path.relative(FOLDER, file), readFileSync(file, 'utf8')]),
    );
  } catch {
    return new Map();
  }
}

const wanted = build(readSpec());
const existing = readExisting();
const stale = [...new Set([...wanted.keys(), ...existing.keys()])].filter(
  (name) => wanted.get(name) !== existing.get(name),
);
if (process.argv.includes('--check')) {
  if (stale.length > 0) {
    console.error('The Postman collection is out of date. Run `npm run contract`.\n');
    console.error(stale.join('\n'));
    process.exit(1);
  }
} else {
  rmSync(FOLDER, { recursive: true, force: true });
  for (const [name, content] of wanted) {
    const file = path.join(FOLDER, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  console.log(`Postman collection: ${stale.length} of ${wanted.size} files changed`);
}
