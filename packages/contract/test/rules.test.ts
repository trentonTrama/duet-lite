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
    'createActionItem',
    'createAgenda',
    'createAgendaItem',
    'createMeetingConversation',
    'createMemory',
    'createMessage',
    'createPlanStep',
    'createQuestion',
    'createTask',
    'createTaskConversation',
    'createTaskLink',
    'updateAgendaItem',
    'updateMemory',
    'updatePlanStep',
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

// Every resource works the same way: see docs/data-model.md.
test('the API is consistent', () => {
  const problems: string[] = [];
  for (const { method, path, operationId, responses } of operations) {
    const name = `${method} ${path} (${operationId})`;
    if (!/^\/api\/[a-z-]+(\/\{\w+Id\}(\/[a-z-]+(\/\{path\})?)?)?$/.test(path))
      problems.push(`${name}: not /api/things, /api/things/{thingId} or one level below`);
    const isOne = path.endsWith('}') || path === '/api/settings';
    const status = responses.find(([code]) => code < 300)?.[0];
    const expected =
      operationId === 'checkToolCall' // answers a question, and adds nothing
        ? { status: 200, verb: 'check' }
        : {
            GET: { status: 200, verb: '(get|list|stream)' },
            POST: { status: 201, verb: 'create' },
            PATCH: { status: 200, verb: 'update' },
            DELETE: { status: 204, verb: 'delete' },
          }[method];
    if (!expected) problems.push(`${name}: use GET, POST, PATCH or DELETE`);
    else {
      if (status !== expected.status) problems.push(`${name}: should answer ${expected.status}`);
      if (!new RegExp(`^${expected.verb}[A-Z]`).test(operationId))
        problems.push(`${name}: should start with ${expected.verb}`);
      if (method !== 'GET' && isOne === (method === 'POST'))
        problems.push(`${name}: POST goes to the list, PATCH and DELETE to one thing`);
    }
  }
  expect(problems).toEqual([]);
});

// Two levels deep is as far as it goes, so a thing has one address however it was found.
test('what is listed under a parent can be read by itself', () => {
  const paths = new Set(operations.map((o) => `${o.method} ${o.path}`));
  const problems = operations
    .filter((o) => /^list/.test(o.operationId) && o.path.includes('}/'))
    // read from disk or found in text; links have nothing more to read; subtasks are tasks
    .map((o) => o.path.split('/').at(-1) ?? '')
    .filter((last) => !['context-files', 'web-links', 'task-links', 'subtasks'].includes(last))
    .filter((last) => ![...paths].some((p) => new RegExp(`^GET /api/${last}/\\{\\w+\\}$`).test(p)));
  expect(problems).toEqual([]);
});

test('every id is a number', () => {
  const problems: string[] = [];
  for (const [name, schema] of Object.entries(spec.components.schemas))
    for (const [key, value] of Object.entries((schema.properties ?? {}) as Record<string, Schema>))
      if (
        (key === 'id' || /Ids?$/.test(key)) &&
        // ids that other programs made up
        !['sessionId', 'calendarEventId'].includes(key) &&
        !JSON.stringify([value.type, value.items]).includes('integer')
      )
        problems.push(`${name}.${key}`);
  expect(problems).toEqual([]);
});

// So the app can open any one thing by its id, and a list is all it needs to know what's there.
test('everything that is stored can be read by itself', () => {
  const paths = new Set(operations.map((o) => `${o.method} ${o.path}`));
  const problems = Object.entries(spec.components.schemas)
    .filter(([, schema]) => Object.hasOwn(schema.properties ?? {}, 'id'))
    // a link has nothing to read but its two ids, and these events aren't stored
    .filter(([name]) => !['TaskLink', 'ChangedEvent'].includes(name))
    .filter(([name]) => {
      const id = name.charAt(0).toLowerCase() + name.slice(1) + 'Id';
      return ![...paths].some((p) => p.startsWith('GET ') && p.endsWith(`/{${id}}`));
    })
    .map(([name]) => name);
  expect(problems).toEqual([]);
});

// A default would be filled in when it's left out, and overwrite what was there.
test('changing one thing leaves the rest alone', () => {
  const problems = Object.entries(spec.components.schemas)
    .filter(([name]) => name.endsWith('Update'))
    .filter(([, schema]) => JSON.stringify(schema).includes('"default"'))
    .map(([name]) => name);
  expect(problems).toEqual([]);
});
