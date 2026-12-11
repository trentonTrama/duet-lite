// Rules about the spec that Spectral can't check.
import { expect, test } from 'vitest';
import { operationsOf, readSpec, type Schema } from '../scripts/spec.ts';

const spec = readSpec();
const operations = operationsOf(spec);

const calledBy = (caller: string) =>
  operations
    .filter((o) => o['x-duet-caller'] === caller)
    .map((o) => o.operationId)
    .sort();

// Claude's runs can be steered by what they read, so this list must not grow by accident.
// Changing it needs a person's review (see CLAUDE.md).
test("Claude's runs may call these and nothing else", () => {
  expect(calledBy('run')).toEqual([
    'createComment',
    'createMemory',
    'createTask',
    'linkTasks',
    'updateMemory',
  ]);
  expect(calledBy('hook')).toEqual(['checkToolCall']);
});

test('the tokens an operation takes match who may call it', () => {
  const tokens = {
    any: [],
    ui: [{ appToken: [] }],
    run: [{ appToken: [] }, { runToken: [] }],
    hook: [{ runToken: [] }],
  };
  for (const operation of operations)
    expect(operation.security, operation.operationId).toEqual(tokens[operation['x-duet-caller']]);
});

// "A missing value is null, never left out."
test('every property in a response is required', () => {
  const problems: string[] = [];
  const seen = new Set<string>();
  const visit = (value: unknown, where: string) => {
    if (Array.isArray(value)) {
      value.forEach((item) => {
        visit(item, where);
      });
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const schema = value as Schema;
    if (typeof schema.$ref === 'string') {
      const name = schema.$ref.split('/').at(-1) ?? '';
      if (seen.has(name)) return;
      seen.add(name);
      visit(spec.components.schemas[name], name);
    }
    const required = (schema.required ?? []) as string[];
    for (const key of Object.keys(schema.properties ?? {}))
      if (!required.includes(key)) problems.push(`${where}.${key}`);
    Object.values(schema).forEach((inner) => {
      visit(inner, where);
    });
  };
  for (const operation of operations)
    for (const [status, response] of operation.responses)
      for (const media of Object.values(response.content ?? {}))
        visit(media.schema, `${operation.operationId} ${status}`);
  expect(problems).toEqual([]);
});
