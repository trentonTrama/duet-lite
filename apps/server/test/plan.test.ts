// Plan steps and questions: how Claude means to do a task, and what it needs to ask.
import { expect, test } from 'vitest';
import type { PlanStep, Question } from '@duet-lite/contract/types';
import { zPlanStep, zQuestion } from '@duet-lite/contract/zod';
import { tasksServer } from './tasks-setup.ts';

const { db, events, ok, fails, startRun } = await tasksServer();

const addTask = (title = 'Plan the offsite') => db.task.create({ data: { title, cwd: '/work' } });
const addStep = async (taskId: number, payload: Record<string, unknown>) =>
  zPlanStep.parse(
    await ok({ method: 'POST', url: `/api/tasks/${taskId}/plan-steps`, payload }, 201),
  ) as PlanStep;
const titles = async (taskId: number) =>
  (
    await ok<PlanStep[]>({ method: 'GET', url: `/api/tasks/${taskId}/plan-steps`, as: 'anyone' })
  ).map((step) => `${step.position}:${step.title}`);
const moveStep = (id: number, payload: Record<string, unknown>) =>
  ok<PlanStep>({ method: 'PATCH', url: `/api/plan-steps/${id}`, payload });

test('adds steps in order, at the end unless placed', async () => {
  const task = await addTask();
  events.take();
  const first = await addStep(task.id, { title: ' Compare dates ' });
  expect(first).toMatchObject({
    title: 'Compare dates',
    position: 1,
    assignee: 'claude',
    isDone: false,
    waitingOn: null,
    conversationId: null,
  });
  expect(events.take()).toEqual([
    expect.objectContaining({
      change: 'created',
      resource: 'plan-step',
      id: first.id,
      taskId: task.id,
    }),
    expect.objectContaining({ change: 'updated', resource: 'task', id: task.id }),
  ]);
  await addStep(task.id, { title: 'Book the venue', waitingOn: 'budget approved' });
  await addStep(task.id, { title: 'Pick the dates', position: 2, assignee: 'user' });
  await addStep(task.id, { title: 'Arrange the bus', position: 99 });
  await addStep(task.id, { title: 'Ask the team', position: 0 });
  expect(await titles(task.id)).toEqual([
    '1:Ask the team',
    '2:Compare dates',
    '3:Pick the dates',
    '4:Book the venue',
    '5:Arrange the bus',
  ]);
});

test('moves, changes and deletes a step, keeping the order a count from 1', async () => {
  const task = await addTask();
  const [a, b, c] = [
    await addStep(task.id, { title: 'A' }),
    await addStep(task.id, { title: 'B' }),
    await addStep(task.id, { title: 'C' }),
  ];
  await moveStep(c.id, { position: 1 });
  expect(await titles(task.id)).toEqual(['1:C', '2:A', '3:B']);
  await moveStep(c.id, { position: 3 });
  expect(await titles(task.id)).toEqual(['1:A', '2:B', '3:C']);

  const done = zPlanStep.parse(await moveStep(b.id, { isDone: true, notes: 'Done on Monday.' }));
  expect(done).toMatchObject({ isDone: true, notes: 'Done on Monday.', position: 2 });
  expect(
    (await db.task.findUniqueOrThrow({ where: { id: task.id }, include: { planSteps: true } }))
      .planSteps,
  ).toHaveLength(3);

  await ok({ method: 'DELETE', url: `/api/plan-steps/${a.id}` }, 204);
  expect(await titles(task.id)).toEqual(['1:B', '2:C']);
  await fails({ method: 'GET', url: `/api/plan-steps/${a.id}` }, 404);
  await fails({ method: 'DELETE', url: `/api/plan-steps/${a.id}` }, 404);
  await fails({ method: 'PATCH', url: `/api/plan-steps/${a.id}`, payload: { isDone: true } }, 404);
});

test('refuses a step without a title, a missing conversation or task', async () => {
  const task = await addTask();
  await fails(
    { method: 'POST', url: `/api/tasks/${task.id}/plan-steps`, payload: { title: ' ' } },
    400,
  );
  await fails(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/plan-steps`,
      payload: { title: 'x', conversationId: 999 },
    },
    400,
  );
  await fails({ method: 'POST', url: '/api/tasks/999/plan-steps', payload: { title: 'x' } }, 404);
  await fails({ method: 'GET', url: '/api/tasks/999/plan-steps' }, 404);
  const other = await addTask('Order food');
  const elsewhere = await db.conversation.create({ data: { taskId: other.id } });
  const own = await db.conversation.create({ data: { taskId: task.id } });
  await fails(
    {
      method: 'POST',
      url: `/api/tasks/${task.id}/plan-steps`,
      payload: { title: 'x', conversationId: elsewhere.id },
    },
    400,
  );
  const step = await addStep(task.id, { title: 'x', conversationId: own.id });
  expect(step.conversationId).toBe(own.id);
  await fails(
    {
      method: 'PATCH',
      url: `/api/plan-steps/${step.id}`,
      payload: { conversationId: elsewhere.id },
    },
    400,
  );
  await fails({ method: 'PATCH', url: `/api/plan-steps/${step.id}`, payload: { title: '' } }, 400);
  // A step stays with its task: a taskId in the body is ignored.
  const kept = await ok<PlanStep>({
    method: 'PATCH',
    url: `/api/plan-steps/${step.id}`,
    payload: { taskId: 1 },
  });
  expect(kept.taskId).toBe(task.id);
});

test('a run can add and change steps, but only the app deletes one', async () => {
  const task = await addTask();
  const { token } = await startRun({ taskId: task.id });
  const step = zPlanStep.parse(
    await ok(
      {
        method: 'POST',
        url: `/api/tasks/${task.id}/plan-steps`,
        payload: { title: 'x' },
        as: { run: token },
      },
      201,
    ),
  );
  await ok({
    method: 'PATCH',
    url: `/api/plan-steps/${step.id}`,
    payload: { isDone: true },
    as: { run: token },
  });
  await fails({ method: 'DELETE', url: `/api/plan-steps/${step.id}`, as: { run: token } }, 403);
});

const ask = async (taskId: number, payload: Record<string, unknown>, as?: { run: string }) =>
  zQuestion.parse(
    await ok({ method: 'POST', url: `/api/tasks/${taskId}/questions`, payload, as }, 201),
  ) as Question;
const answer = (id: number, payload: Record<string, unknown>) =>
  ok<Question>({ method: 'PATCH', url: `/api/questions/${id}`, payload });

test('Claude asks, and the user answers or dismisses', async () => {
  const task = await addTask();
  const { token } = await startRun({ taskId: task.id });
  events.take();
  const budget = await ask(
    task.id,
    { text: ' What is the budget? ', options: ['$500', ' ', '$800'] },
    { run: token },
  );
  expect(budget).toMatchObject({
    text: 'What is the budget?',
    options: ['$500', '$800'],
    status: 'open',
    answer: null,
  });
  expect(events.take().map((event) => 'resource' in event && event.resource)).toEqual([
    'question',
    'task',
  ]);
  const partners = await ask(task.id, { text: 'Invite partners?' });

  await fails(
    { method: 'PATCH', url: `/api/questions/${budget.id}`, payload: { status: 'answered' } },
    400,
  );
  await fails(
    {
      method: 'PATCH',
      url: `/api/questions/${budget.id}`,
      payload: { answer: '$800' },
      as: { run: token },
    },
    403,
  );
  expect(zQuestion.parse(await answer(budget.id, { answer: ' $800 ' }))).toMatchObject({
    status: 'answered',
    answer: '$800',
  });
  expect(await answer(partners.id, { status: 'dismissed' })).toMatchObject({
    status: 'dismissed',
    answer: null,
  });
  expect(await answer(partners.id, { status: 'open' })).toMatchObject({ status: 'open' });
  // Reopened, it's asked again: the old answer goes.
  await answer(partners.id, { answer: 'Yes' });
  expect(await answer(partners.id, { status: 'open' })).toMatchObject({
    status: 'open',
    answer: null,
  });

  const ids = async (url: string) =>
    (await ok<Question[]>({ method: 'GET', url, as: 'anyone' })).map((q) => q.id);
  expect(await ids(`/api/tasks/${task.id}/questions`)).toEqual([budget.id, partners.id]);
  expect(await ids('/api/questions?status=answered')).toContain(budget.id);
  expect(await ids('/api/questions?status=answered')).not.toContain(partners.id);
  expect(await ok({ method: 'GET', url: `/api/questions/${budget.id}` })).toMatchObject({
    answer: '$800',
  });

  await ok({ method: 'DELETE', url: `/api/questions/${partners.id}` }, 204);
  await fails({ method: 'GET', url: `/api/questions/${partners.id}` }, 404);
  await fails({ method: 'DELETE', url: `/api/questions/${partners.id}` }, 404);
});

test('refuses an empty question, or one for a task that isn’t there', async () => {
  const task = await addTask();
  await fails(
    { method: 'POST', url: `/api/tasks/${task.id}/questions`, payload: { text: ' ' } },
    400,
  );
  await fails({ method: 'POST', url: '/api/tasks/999/questions', payload: { text: 'x' } }, 404);
  await fails({ method: 'GET', url: '/api/tasks/999/questions' }, 404);
});
