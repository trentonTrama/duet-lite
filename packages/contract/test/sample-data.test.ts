// The examples in the spec are the mock's data, so they have to tell one story: if task 12 is in
// project 3, every response says so. See docs/postman.md.
import { isDeepStrictEqual } from 'node:util';
import { expect, test } from 'vitest';
import { operationsOf, readSpec, type Schema } from '../scripts/spec.ts';

type Item = Record<string, unknown> & { id: number };

const spec = readSpec();
const operations = operationsOf(spec);
const nameOf = (schema?: Schema) =>
  typeof schema?.$ref === 'string' ? (schema.$ref.split('/').at(-1) ?? '') : '';

// Every record in the examples, by resource: what reads return, and what `create` adds.
const resources: Record<string, Item[]> = {};
const added: Record<string, Item[]> = {};
for (const { method, responses } of operations) {
  const body = responses.find(([status]) => status < 300)?.[1].content?.['application/json'];
  const name = nameOf(body?.schema) || nameOf(body?.schema?.items as Schema | undefined);
  const properties = spec.components.schemas[name]?.properties ?? {};
  if (!Object.hasOwn(properties, 'id') || method === 'PATCH') continue;
  const into = ((method === 'GET' ? resources : added)[name] ??= []);
  for (const item of [body?.example].flat() as Item[])
    if (!into.some((other) => isDeepStrictEqual(other, item))) into.push(item);
}
const all = (name: string) => {
  const items = resources[name];
  if (!items) throw new Error(`The spec has no ${name} examples`);
  return items;
};

// Every field that points at another resource.
const pointers: Record<string, string> = {
  taskId: 'Task',
  parentId: 'Task',
  relatedTaskId: 'Task',
  projectId: 'Project',
  suggestedProjectId: 'Project',
  meetingId: 'Meeting',
  seriesId: 'MeetingSeries',
  agendaId: 'Agenda',
  agendaItemId: 'AgendaItem',
  conversationId: 'Conversation',
  messageId: 'Message',
  agentId: 'Agent',
  agentIds: 'Agent',
  documentId: 'Document',
  changedDocumentIds: 'Document',
  runId: 'Run',
  activeRunId: 'Run',
  sentByRunId: 'Run',
  approvalId: 'Approval',
  scheduleId: 'Schedule',
  promptId: 'Prompt',
  memoryIds: 'Memory',
  personId: 'Person',
};
const tagged: Record<string, string> = {
  project: 'Project',
  task: 'Task',
  meeting: 'Meeting',
  agenda: 'Agenda',
  'agenda-item': 'AgendaItem',
  'action-item': 'ActionItem',
  document: 'Document',
  person: 'Person',
};

test('every read of a record says the same thing', () => {
  for (const [name, items] of Object.entries(resources))
    expect(new Set(items.map((item) => item.id)).size, name).toBe(items.length);
});

test('a list under a parent has exactly what belongs to it', () => {
  // These reach their parent through something else: an agenda, who was invited, a tag.
  const indirect = [
    'listMeetingActionItems',
    'listTaskTaskLinks',
    'listMeetingPeople',
    'listPersonMeetings',
    'listPersonConversations',
  ];
  for (const { operationId, path, parameters, responses } of operations) {
    const parent = /^\/api\/[a-z-]+\/\{(\w+)\}\/[a-z-]+$/.exec(path)?.[1];
    const body = responses.find(([status]) => status === 200)?.[1].content?.['application/json'];
    const items = resources[nameOf(body?.schema?.items as Schema | undefined)];
    if (!parent || !items || indirect.includes(operationId)) continue;
    const field =
      { listSubtasks: 'parentId', listMeetingSeriesMeetings: 'seriesId' }[operationId] ?? parent;
    const id = parameters.find((p) => p.name === parent)?.example;
    const ids = items.filter((item) => item[field] === id).map((item) => item.id);
    const listed = (body?.example as Item[]).map((item) => item.id);
    expect(listed.sort(), operationId).toEqual(ids.sort());
  }
});

test('everything pointed at exists', () => {
  const problems: string[] = [];
  const unknown = new Set<string>();
  const check = (name: string, id: unknown, where: string) => {
    // What an update or create answers may point at something it just added.
    const ids = [...all(name), ...(added[name] ?? [])].map((item) => item.id);
    if (id !== null && !ids.includes(id as number))
      problems.push(`${where}: ${name} ${JSON.stringify(id)}`);
  };
  const visit = (value: unknown, where: string) => {
    if (value === null || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      const target = pointers[key];
      if (target) for (const id of [inner].flat()) check(target, id, where);
      else if (key === 'resourceId')
        check(tagged[(value as { resource: string }).resource] ?? '', inner, where);
      else if (/Ids?$/.test(key) && !['sessionId', 'calendarEventId'].includes(key))
        unknown.add(key);
      visit(inner, where);
    }
  };
  for (const operation of operations)
    for (const [, response] of operation.responses)
      visit(response.content?.['application/json']?.example, operation.operationId);
  expect(problems).toEqual([]);
  expect([...unknown], 'add these to `pointers`').toEqual([]);
});

test('nothing belongs to both a task and a meeting', () => {
  for (const name of ['Conversation', 'Document', 'Run', 'Approval'])
    for (const { id, kind, taskId, meetingId, conversationId, scheduleId } of all(name)) {
      const where = `${name} ${id}`;
      expect(taskId !== null && meetingId !== null, where).toBe(false);
      if (name === 'Conversation') continue; // it can stand alone
      // Its calendar sync points at it instead.
      if (name === 'Run' && kind === 'calendar-sync') continue;
      const owners = [taskId, meetingId, conversationId, scheduleId];
      const count = owners.filter((owner) => typeof owner === 'number').length;
      expect(count, where).toBeGreaterThan(0);
      if (name === 'Document') expect(count, where).toBe(1);
    }
});

test('an action item comes up under an item of its own agenda', () => {
  for (const item of all('ActionItem')) {
    const from = all('AgendaItem').find(({ id }) => id === item.agendaItemId);
    if (from) expect(from.agendaId, `action item ${item.id}`).toBe(item.agendaId);
  }
});

test('a conversation says how its posts start and how many replies there are', () => {
  for (const id of new Set(all('Message').map((message) => message.conversationId))) {
    const posts = all('Message')
      .filter((message) => message.conversationId === id)
      .sort((a, b) => a.id - b.id);
    const conversation = all('Conversation').find((one) => one.id === id);
    expect(conversation?.blurb).toBe(posts[0]?.body);
    expect(conversation?.replyCount).toBe(posts.length - 1);
  }
});

test('counts add up', () => {
  const [Task, Project, Conversation] = [all('Task'), all('Project'), all('Conversation')];
  const [Document, PlanStep] = [all('Document'), all('PlanStep')];
  const [Question, Approval] = [all('Question'), all('Approval')];
  for (const task of Task) {
    const of = (items: Item[]) => items.filter((item) => item.taskId === task.id);
    expect(task.counts, String(task.title)).toEqual({
      conversations: of(Conversation).length,
      unreadConversations: of(Conversation).filter((c) => c.isUnread).length,
      documents: of(Document).length,
      planSteps: of(PlanStep).length,
      planStepsDone: of(PlanStep).filter((s) => s.isDone).length,
      openQuestions: of(Question).filter((q) => q.status === 'open').length,
      pendingApprovals: of(Approval).filter((a) => a.status === 'pending').length,
    });
  }
  for (const project of Project) {
    const mine = Task.filter((t) => t.projectId === project.id);
    const closed = mine.filter((t) => t.status === 'done' || t.status === 'dismissed').length;
    expect(project.counts, String(project.title)).toEqual({
      tasks: mine.length,
      open: mine.length - closed,
      closed,
      unread: mine.filter((t) => t.isUnread).length,
      running: mine.filter((t) => t.activeRunId !== null).length,
    });
  }
});

// So every state the app can show can be built against the mock.
const isAlone = (c: Item) => c.taskId === null && c.meetingId === null;
test.each<[string, string, (item: Item) => boolean]>([
  ['a task inside another', 'Task', (t) => t.parentId !== null],
  ['a task Claude is working on', 'Task', (t) => t.activeRunId !== null],
  ['a task whose run failed', 'Task', (t) => t.lastRunStatus === 'failed'],
  ['a task a schedule made', 'Task', (t) => t.scheduleId !== null],
  ['a task that came out of a conversation', 'Task', (t) => t.conversationId !== null],
  ['a step that is waiting', 'PlanStep', (s) => s.waitingOn !== null],
  ['an open question', 'Question', (q) => q.status === 'open'],
  ['a pending approval', 'Approval', (a) => a.status === 'pending'],
  ['a failed approval', 'Approval', (a) => a.status === 'failed'],
  ['an action item with a task', 'ActionItem', (a) => a.taskId !== null],
  ['an action item without one', 'ActionItem', (a) => a.taskId === null],
  ['a conversation that stands alone', 'Conversation', isAlone],
  ['a conversation about a meeting', 'Conversation', (c) => c.meetingId !== null],
  ['one with several agents', 'Conversation', (c) => (c.agentIds as number[]).length > 1],
  ['a message from the user', 'Message', (m) => m.author === 'user'],
  ['a message from another agent', 'Message', (m) => Number(m.agentId) > 1],
  ['a meeting with a summary', 'Document', (d) => d.kind === 'summary'],
  ['a meeting added by hand', 'Meeting', (m) => m.source === 'manual'],
  ['a schedule that failed', 'Run', (r) => r.scheduleId !== null && r.status === 'failed'],
  ['a memory to review', 'Memory', (m) => m.isReviewed === false],
])('there is %s', (_, name, isIt) => {
  expect(all(name).some(isIt)).toBe(true);
});
