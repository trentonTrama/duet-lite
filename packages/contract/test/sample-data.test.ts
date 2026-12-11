// The examples in the spec are the mock's data, so they have to tell one story: if task 12 is in
// project 3, every response says so. See docs/postman.md.
import { expect, test } from 'vitest';
import { operationsOf, readSpec } from '../scripts/spec.ts';

type Item = Record<string, unknown> & { id: number };

const operations = operationsOf(readSpec());

function exampleOf(operationId: string): unknown {
  const operation = operations.find((o) => o.operationId === operationId);
  if (!operation) throw new Error(`The spec has no ${operationId}`);
  const [, response] = operation.responses.find(([status]) => status < 300) ?? [];
  return response?.content?.['application/json']?.example;
}
const list = (operationId: string) => exampleOf(operationId) as Item[];

// Every resource: its name in the spec, and what's in its list.
const resources = {
  Task: list('listTasks'),
  TaskLink: list('listTaskLinks'),
  PlanStep: list('listPlanSteps'),
  Question: list('listQuestions'),
  Project: list('listProjects'),
  Meeting: list('listMeetings'),
  MeetingSeries: list('listMeetingSeries'),
  CalendarSync: list('listCalendarSyncs'),
  Agenda: list('listAgendas'),
  AgendaItem: list('listAgendaItems'),
  ActionItem: list('listActionItems'),
  Thread: list('listThreads'),
  Comment: list('listComments'),
  Document: list('listDocuments'),
  Run: list('listRuns'),
  Approval: list('listApprovals'),
  Schedule: list('listSchedules'),
  Prompt: list('listPrompts'),
  Memory: list('listMemories'),
};

// Every field that points at another resource.
const pointers: Record<string, keyof typeof resources> = {
  taskId: 'Task',
  parentId: 'Task',
  relatedTaskId: 'Task',
  projectId: 'Project',
  suggestedProjectId: 'Project',
  meetingId: 'Meeting',
  seriesId: 'MeetingSeries',
  agendaId: 'Agenda',
  agendaItemId: 'AgendaItem',
  threadId: 'Thread',
  commentId: 'Comment',
  documentId: 'Document',
  changedDocumentIds: 'Document',
  runId: 'Run',
  activeRunId: 'Run',
  sentByRunId: 'Run',
  approvalId: 'Approval',
  scheduleId: 'Schedule',
  promptId: 'Prompt',
  memoryIds: 'Memory',
};

test('every resource has a list, and ids are used once', () => {
  const listed = operations.map((o) => o.operationId).filter((id) => /^list/.test(id));
  // These two read files and text, and store nothing.
  expect(listed.length - 2).toBe(Object.keys(resources).length);
  for (const [name, items] of Object.entries(resources))
    expect(new Set(items.map((item) => item.id)).size, name).toBe(items.length);
});

test('reading one agrees with the list', () => {
  for (const [name, items] of Object.entries(resources)) {
    if (name === 'TaskLink') continue; // only listed
    expect(items, name).toContainEqual(exampleOf(`get${name}`));
  }
});

test('everything pointed at exists', () => {
  const problems: string[] = [];
  const unknown = new Set<string>();
  // What an update or create answers may point at the thing it just added.
  const added = (name: string) => {
    const operation = operations.find((o) => o.operationId === `create${name}`);
    return operation ? (exampleOf(`create${name}`) as Item).id : undefined;
  };
  const visit = (value: unknown, where: string) => {
    if (value === null || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      const target = pointers[key];
      if (target) {
        const ids = [...resources[target].map((item) => item.id), added(target)];
        for (const id of [inner].flat())
          if (id !== null && !ids.includes(id as number))
            problems.push(`${where}: ${key} ${String(id)}`);
      } else if (/Ids?$/.test(key) && !['sessionId', 'calendarEventId'].includes(key))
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

test('what belongs to a task or a meeting belongs to exactly one', () => {
  for (const name of ['Thread', 'Document', 'Run', 'Approval'] as const)
    for (const item of resources[name]) {
      const owners = [item.taskId, item.meetingId].filter((id) => id !== null).length;
      const isScheduleFailure = name === 'Run' && item.kind === 'schedule' && owners === 0;
      expect(isScheduleFailure ? 1 : owners, `${name} ${item.id}`).toBe(1);
    }
});

test('an action item comes up under an item of its own agenda', () => {
  for (const item of resources.ActionItem) {
    const from = resources.AgendaItem.find(({ id }) => id === item.agendaItemId);
    if (from) expect(from.agendaId, `action item ${item.id}`).toBe(item.agendaId);
  }
});

test('counts add up', () => {
  const { Task, Project, Thread, Comment, Document, PlanStep, Question, Approval } = resources;
  for (const task of Task) {
    const of = (items: Item[]) => items.filter((item) => item.taskId === task.id);
    const threads = of(Thread).map((thread) => thread.id);
    expect(task.counts, String(task.title)).toMatchObject({
      comments: Comment.filter((c) => threads.includes(Number(c.threadId))).length,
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
const { Task, Question, PlanStep, Approval, Run, ActionItem, Document, Meeting, Memory } =
  resources;
test.each<[string, boolean]>([
  ['a task inside another', Task.some((t) => t.parentId !== null)],
  ['a task Claude is working on', Task.some((t) => t.activeRunId !== null)],
  ['a task whose run failed', Task.some((t) => t.lastRunStatus === 'failed')],
  ['a task a schedule made', Task.some((t) => t.scheduleId !== null)],
  ['a step that is waiting', PlanStep.some((s) => s.waitingOn !== null)],
  ['an open question', Question.some((q) => q.status === 'open')],
  ['a pending approval', Approval.some((a) => a.status === 'pending')],
  ['a failed approval', Approval.some((a) => a.status === 'failed')],
  ['an action item with a task', ActionItem.some((a) => a.taskId !== null)],
  ['an action item without one', ActionItem.some((a) => a.taskId === null)],
  ['a meeting with a summary', Document.some((d) => d.kind === 'summary')],
  ['a meeting added by hand', Meeting.some((m) => m.source === 'manual')],
  ['a schedule that failed', Run.some((r) => r.scheduleId !== null && r.status === 'failed')],
  ['a memory to review', Memory.some((m) => m.isReviewed === false)],
])('there is %s', (_, isThere) => {
  expect(isThere).toBe(true);
});
