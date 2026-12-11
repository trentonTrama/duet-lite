// The examples in the spec are the mock's data, so they have to tell one story: if TODO 12 is in
// project 3, every response says so. See docs/postman.md.
import { expect, test } from 'vitest';
import { operationsOf, readSpec } from '../scripts/spec.ts';

type Item = Record<string, unknown>;

const operations = operationsOf(readSpec());

function exampleOf(operationId: string): unknown {
  const operation = operations.find((o) => o.operationId === operationId);
  if (!operation) throw new Error(`The spec has no ${operationId}`);
  const [, response] = operation.responses.find(([status]) => status < 300) ?? [];
  return response?.content?.['application/json']?.example;
}
const list = (operationId: string) => exampleOf(operationId) as Item[];
const one = (operationId: string) => exampleOf(operationId) as Item;

const tasks = list('listTasks');
const projects = list('listProjects');
const meetings = list('listMeetings');
const schedules = list('listSchedules');
const actions = list('listActions');
const memories = list('listMemories');
const ids = (items: Item[]) => items.map((item) => item.id);

// What the write examples add.
const NEW_TASK = one('createTask').id;
const NEW_MEETING = one('createMeeting').id;

test.each([
  ['getTask', tasks],
  ['getProject', projects],
  ['getMeeting', meetings],
  ['getSchedule', schedules],
  ['getMemory', memories],
])('%s agrees with the list', (operationId, items) => {
  const detail = one(operationId);
  expect(detail).toMatchObject(items.find((item) => item.id === detail.id) ?? { found: false });
});

test('everything mentioned exists', () => {
  const taskIds = [...ids(tasks), NEW_TASK];
  const meetingIds = [...ids(meetings), NEW_MEETING];
  const known: Record<string, unknown[]> = {
    taskId: taskIds,
    parentId: taskIds,
    rootTaskId: taskIds,
    fromTaskId: taskIds,
    relatedIds: taskIds,
    projectId: ids(projects),
    suggestedProjectId: ids(projects),
    meetingId: meetingIds,
    fromMeetingId: meetingIds,
    mentionedInMeetingIds: meetingIds,
    scheduleId: ids(schedules),
    actionId: ids(actions),
    includedIds: ids(memories),
  };
  const comments = (one('getTask').comments as Item[]).map((comment) => comment.id);
  const problems: string[] = [];
  const visit = (value: unknown, where: string) => {
    if (value === null || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      const isComment = 'isWrapUp' in value;
      const allowed = key === 'parentId' && isComment ? comments : known[key];
      for (const id of allowed ? [inner].flat() : [])
        if (id !== null && !allowed?.includes(id))
          problems.push(`${where}: ${key} ${JSON.stringify(id)}`);
      visit(inner, where);
    }
  };
  for (const operation of operations)
    for (const [, response] of operation.responses)
      visit(response.content?.['application/json']?.example, operation.operationId);
  expect(problems).toEqual([]);
});

test('counts add up', () => {
  for (const project of projects) {
    const mine = tasks.filter((t) => t.projectId === project.id && t.kind !== 'meeting');
    const closed = mine.filter((t) => t.status === 'done' || t.status === 'dismissed');
    expect(project.counts, String(project.title)).toEqual({
      total: mine.length,
      open: mine.length - closed.length,
      done: closed.length,
      unread: mine.filter((t) => Number(t.unreadCount) > 0).length,
      running: mine.filter((t) => t.activeRun !== null).length,
    });
  }
  const task = one('getTask') as Item & { comments: Item[]; artifacts: Item[]; plan: Item };
  expect(task.commentCount).toBe(task.comments.length);
  expect(task.artifactCount).toBe(task.artifacts.length);
  expect(task.openQuestionCount).toBe((task.plan.questions as Item[]).length);
});

test("the plan's steps and questions are where they say they are", () => {
  const plan = (one('getTask') as { plan: Record<string, unknown> }).plan;
  const lines = String(plan.markdown).split('\n');
  for (const step of plan.steps as Item[]) expect(lines[Number(step.line)]).toContain(step.text);
  for (const question of plan.questions as Item[])
    expect(lines[Number(question.line)]).toBe(question.raw);
});

// So every state the app can show can be built against the mock.
test.each<[string, () => unknown]>([
  ['a TODO with sub-TODOs', () => tasks.some((t) => t.parentId !== null)],
  ['a TODO with a plan and open questions', () => tasks.some((t) => Number(t.openQuestionCount))],
  ['a TODO Claude is working on', () => tasks.some((t) => t.activeRun !== null)],
  ['a TODO whose run failed', () => tasks.some((t) => t.hasFailedRun)],
  ['a TODO waiting for approval', () => tasks.some((t) => Number(t.pendingApprovalCount))],
  ['a pending approval', () => list('listApprovals').some((a) => a.status === 'pending')],
  ['a failed approval', () => list('listApprovals').some((a) => a.status === 'failed')],
  ['a summarized meeting', () => meetings.some((m) => (m.documents as string[]).length > 0)],
  ['an upcoming meeting', () => meetings.some((m) => m.seriesId && m.taskId === null)],
  ['a schedule with history', () => (one('getSchedule').history as Item[]).length > 0],
  ['a schedule that failed', () => (one('getSchedule').history as Item[]).some((r) => r.error)],
  ['a memory to review', () => memories.some((m) => m.isReviewed === false)],
])('there is %s', (_, find) => {
  expect(find()).toBeTruthy();
});
