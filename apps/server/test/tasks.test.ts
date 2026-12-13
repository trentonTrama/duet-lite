// Tasks: adding, reading, changing and deleting them, including tasks inside tasks, and read and unread.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Task } from '@duet-lite/contract/types';
import { zTask } from '@duet-lite/contract/zod';
import { tasksServer } from './tasks-setup.ts';

const { folder, db, events, call, ok, fails, startRun } = await tasksServer();

const addTask = async (payload: Record<string, unknown>, as?: { run: string }) =>
  zTask.parse(await ok({ method: 'POST', url: '/api/tasks', payload, as }, 201)) as Task;
const getTask = async (id: number) =>
  zTask.parse(await ok({ method: 'GET', url: `/api/tasks/${id}`, as: 'anyone' })) as Task;
const listOf = async (url: string) =>
  (await ok<Task[]>({ method: 'GET', url, as: 'anyone' })).map((t) => t.id);

test('adds a task with the defaults, and tells the app', async () => {
  events.take();
  const task = await addTask({
    title: '  Order team t-shirts ',
    description: 'Sizes in the sheet.',
  });
  expect(task).toMatchObject({
    title: 'Order team t-shirts',
    isTitlePending: false,
    description: 'Sizes in the sheet.',
    status: 'open',
    isClaudeEnabled: true,
    cwd: '/work',
    parentId: null,
    isUnread: false,
    snippet: null,
    // Claude starts planning it, in a conversation of its own (task-runs.test.ts).
    counts: { conversations: 1, documents: 0, planSteps: 0, openQuestions: 0 },
  });
  expect(events.take()[0]).toEqual(
    expect.objectContaining({ change: 'created', resource: 'task', id: task.id, taskId: task.id }),
  );
  // The same task, but for its run, which has moved on meanwhile.
  const butRun = (read: Task) => ({ ...read, activeRunId: null, lastRunStatus: null });
  expect(butRun(await getTask(task.id))).toEqual(butRun(task));
});

test('needs a title, a description or a saved prompt', async () => {
  const error = await fails({ method: 'POST', url: '/api/tasks', payload: { title: ' ' } }, 400);
  expect(error.message).toBe('Give the task a title or a description.');
});

test('a task without a title waits for Claude to name it', async () => {
  const task = await addTask({ description: '## Find a venue\n\nFor about 20 people.' });
  expect(task).toMatchObject({ title: 'Find a venue', isTitlePending: true });
  const renamed = zTask.parse(
    await ok({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { title: 'Venues' } }),
  );
  expect(renamed).toMatchObject({ title: 'Venues', isTitlePending: false });
});

test('a saved prompt goes before the description, and sets where Claude works', async () => {
  const prompt = await db.prompt.create({
    data: { title: 'Weekly digest', instructions: 'Sum up the week.', cwd: '/digests' },
  });
  const task = await addTask({ promptId: prompt.id, description: 'Only the launch.' });
  expect(task).toMatchObject({
    description: 'Sum up the week.\n\nOnly the launch.',
    promptId: prompt.id,
    cwd: '/digests',
    isTitlePending: true,
  });
  const plain = await addTask({ promptId: prompt.id });
  expect(plain).toMatchObject({ title: 'Weekly digest', isTitlePending: false });
  await fails({ method: 'POST', url: '/api/tasks', payload: { promptId: 999 } }, 400);
});

test('refuses links to things that don’t exist, and a folder that isn’t a full path', async () => {
  for (const payload of [
    { title: 'x', projectId: 999 },
    { title: 'x', conversationId: 999 },
    { title: 'x', parentId: 999 },
    { title: 'x', cwd: 'relative/folder' },
  ]) {
    await fails({ method: 'POST', url: '/api/tasks', payload }, 400);
  }
});

test('tasks go one level deep', async () => {
  const parent = await addTask({ title: 'Plan the offsite' });
  const child = await addTask({ title: 'Book rooms', parentId: parent.id });
  const other = await addTask({ title: 'Order food' });
  expect(await listOf(`/api/tasks/${parent.id}/subtasks`)).toEqual([child.id]);

  await fails(
    { method: 'POST', url: '/api/tasks', payload: { title: 'x', parentId: child.id } },
    400,
  );
  const patch = (id: number, parentId: number) =>
    call({ method: 'PATCH', url: `/api/tasks/${id}`, payload: { parentId }, headers: {} });
  expect((await patch(parent.id, other.id)).statusCode).toBe(400); // it has tasks inside it
  expect((await patch(other.id, other.id)).statusCode).toBe(400);

  events.take();
  const moved = zTask.parse(
    await ok({ method: 'PATCH', url: `/api/tasks/${child.id}`, payload: { parentId: null } }),
  );
  expect(moved.parentId).toBeNull();
  expect(events.take().map((event) => 'id' in event && event.id)).toEqual([child.id, parent.id]);
  await fails({ method: 'GET', url: '/api/tasks/999/subtasks' }, 404);
});

test('lists tasks by status, and under a project, conversation or schedule', async () => {
  const project = await db.project.create({ data: { key: 'OFF', title: 'Offsite' } });
  const conversation = await db.conversation.create({ data: {} });
  const schedule = await db.schedule.create({
    data: { title: 'Digest', cron: '0 9 * * 1', cwd: '/w' },
  });
  const inProject = await addTask({
    title: 'In the project',
    projectId: project.id,
    status: 'blocked',
  });
  const fromChat = await addTask({ title: 'From a chat', conversationId: conversation.id });
  const fromSchedule = await db.task.create({
    data: { title: 'Digest', cwd: '/w', scheduleId: schedule.id },
  });

  expect(await listOf('/api/tasks?status=blocked')).toEqual([inProject.id]);
  expect(await listOf(`/api/projects/${project.id}/tasks`)).toEqual([inProject.id]);
  expect(await listOf(`/api/conversations/${conversation.id}/tasks`)).toEqual([fromChat.id]);
  expect(await listOf(`/api/schedules/${schedule.id}/tasks`)).toEqual([fromSchedule.id]);
  expect(inProject.cwd).toBe('/work');
  for (const parent of ['projects', 'conversations', 'schedules']) {
    await fails({ method: 'GET', url: `/api/${parent}/999/tasks` }, 404);
  }
});

test('works out read and unread, counts, the snippet and runs', async () => {
  // Claude off, so only the runs and conversations made here count.
  const task = await addTask({ title: 'Plan the offsite', isClaudeEnabled: false });
  const old = new Date('2026-12-01T09:00:00Z');
  const latest = new Date('2026-12-02T09:00:00Z');
  const { run } = await startRun({ taskId: task.id });
  const unread = await db.conversation.create({
    data: { taskId: task.id, lastReadAt: old, lastMessageAt: latest },
  });
  await db.conversation.create({
    data: { taskId: task.id, lastReadAt: latest, lastMessageAt: old },
  });
  await db.message.createMany({
    data: [
      { conversationId: unread.id, author: 'agent', body: 'Earlier.', createdAt: old },
      {
        conversationId: unread.id,
        author: 'agent',
        body: `I compared   dates.\n${'x'.repeat(200)}`,
        createdAt: latest,
      },
      { conversationId: unread.id, author: 'user', body: 'Thanks', createdAt: latest },
    ],
  });
  await db.planStep.createMany({ data: [{ taskId: task.id, isDone: true }, { taskId: task.id }] });
  await db.question.createMany({
    data: [{ taskId: task.id }, { taskId: task.id, status: 'answered' }],
  });
  await db.document.create({
    data: { taskId: task.id, name: 'a.md', path: `tasks/${task.id}/a.md` },
  });
  await db.approval.create({
    data: { runId: run.id, taskId: task.id, tool: 'slack', input: {}, callKey: 'k' },
  });
  await db.run.create({
    data: { agentId: run.agentId, taskId: task.id, kind: 'plan', status: 'queued' },
  });

  const read = await getTask(task.id);
  expect(read).toMatchObject({
    isUnread: true,
    activeRunId: run.id,
    lastRunStatus: 'queued',
    counts: {
      conversations: 2,
      unreadConversations: 1,
      documents: 1,
      planSteps: 2,
      planStepsDone: 1,
      openQuestions: 1,
      pendingApprovals: 1,
    },
  });
  expect(read.snippet).toMatch(/^I compared dates\. x+…$/);
  expect(read.snippet).toHaveLength(140);

  const marked = zTask.parse(
    await ok({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { isUnread: false } }),
  );
  expect(marked).toMatchObject({ isUnread: false, counts: { unreadConversations: 0 } });
  const again = zTask.parse(
    await ok({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { isUnread: true } }),
  );
  expect(again).toMatchObject({ isUnread: true, counts: { unreadConversations: 1 } });

  // Nothing to read: a conversation with no messages stays read.
  const quiet = await addTask({ title: 'Quiet', isClaudeEnabled: false });
  await db.conversation.create({ data: { taskId: quiet.id } });
  const unchanged = zTask.parse(
    await ok({ method: 'PATCH', url: `/api/tasks/${quiet.id}`, payload: { isUnread: true } }),
  );
  expect(unchanged.isUnread).toBe(false);
});

test('a run’s tasks start with Claude off past the limits, and can’t choose the folder', async () => {
  const source = await addTask({ title: 'Plan the offsite' });
  const { token } = await startRun({ taskId: source.id });
  const added: Task[] = [];
  for (let i = 0; i < 9; i++) {
    added.push(
      await addTask({ title: `Step ${i}`, parentId: source.id, cwd: '/elsewhere' }, { run: token }),
    );
  }
  expect(added.map((task) => task.isClaudeEnabled)).toEqual([
    ...Array<boolean>(8).fill(true),
    false,
  ]);
  expect(new Set(added.map((task) => task.cwd))).toEqual(new Set(['/work']));

  // From a task that has a parent, Claude is always off.
  const { token: childRun } = await startRun({ taskId: added[0]?.id });
  const deeper = await addTask({ title: 'Deeper' }, { run: childRun });
  expect(deeper).toMatchObject({ isClaudeEnabled: false, parentId: source.id });

  // A task's run that names no parent adds inside its task, so the limit still counts it.
  const other = await addTask({ title: 'Plan the launch' });
  const { token: launchRun } = await startRun({ taskId: other.id });
  const unparented: Task[] = [];
  for (let i = 0; i < 9; i++)
    unparented.push(await addTask({ title: `Idea ${i}` }, { run: launchRun }));
  expect(new Set(unparented.map((task) => task.parentId))).toEqual(new Set([other.id]));
  expect(unparented.filter((task) => task.isClaudeEnabled)).toHaveLength(8);

  const conversation = await db.conversation.create({ data: {} });
  const { token: chatRun } = await startRun({ conversationId: conversation.id });
  const fromChat: Task[] = [];
  for (let i = 0; i < 13; i++) {
    fromChat.push(
      await addTask({ title: `Idea ${i}`, conversationId: conversation.id }, { run: chatRun }),
    );
  }
  expect(fromChat.filter((task) => task.isClaudeEnabled)).toHaveLength(12);

  const meeting = await db.meeting.create({ data: { title: 'Weekly sync' } });
  const agenda = await db.agenda.create({ data: { meetingId: meeting.id } });
  const { token: meetingRun } = await startRun({ meetingId: meeting.id });
  const fromMeeting: Task[] = [];
  for (let i = 0; i < 13; i++) {
    const task = await addTask({ title: `Action ${i}` }, { run: meetingRun });
    await db.actionItem.create({ data: { agendaId: agenda.id, taskId: task.id } });
    fromMeeting.push(task);
  }
  expect(fromMeeting.filter((task) => task.isClaudeEnabled)).toHaveLength(12);
});

test('deleting a task takes what belongs to it, keeps the rest, and never reuses its id', async () => {
  const task = await addTask({ title: 'Plan the offsite' });
  const child = await addTask({ title: 'Book rooms', parentId: task.id });
  const other = await addTask({ title: 'Order food' });
  await db.taskLink.create({ data: { taskId: other.id, relatedTaskId: task.id } });
  const { run } = await startRun({ taskId: task.id });
  const conversation = await db.conversation.create({ data: { taskId: task.id } });
  const tagged = await db.conversation.create({ data: {} });
  await db.conversationTag.create({
    data: { conversationId: tagged.id, resource: 'task', resourceId: task.id },
  });
  const meeting = await db.meeting.create({ data: { title: 'Weekly sync' } });
  const agenda = await db.agenda.create({ data: { meetingId: meeting.id } });
  const item = await db.actionItem.create({
    data: { agendaId: agenda.id, taskId: task.id, title: 'Rooms' },
  });
  const files = path.join(folder, 'tasks', String(task.id));
  mkdirSync(files, { recursive: true });
  writeFileSync(path.join(files, 'notes.md'), 'Notes');

  events.take();
  expect((await call({ method: 'DELETE', url: `/api/tasks/${task.id}` })).statusCode).toBe(204);
  expect(events.take()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ change: 'deleted', resource: 'task', id: task.id }),
      expect.objectContaining({ change: 'deleted', resource: 'conversation', id: conversation.id }),
      expect.objectContaining({ change: 'updated', resource: 'task', id: child.id }),
      expect.objectContaining({ change: 'updated', resource: 'action-item', id: item.id }),
      expect.objectContaining({ change: 'deleted', resource: 'task-link', taskId: other.id }),
    ]),
  );

  await fails({ method: 'GET', url: `/api/tasks/${task.id}` }, 404);
  await fails({ method: 'DELETE', url: `/api/tasks/${task.id}` }, 404);
  expect(await listOf('/api/tasks')).not.toContain(task.id);
  expect((await getTask(child.id)).parentId).toBeNull();
  expect(await db.taskLink.count({ where: { relatedTaskId: task.id } })).toBe(0);
  expect(await db.run.findUnique({ where: { id: run.id } })).toBeNull();
  expect(await db.conversation.findUnique({ where: { id: conversation.id } })).toBeNull();
  expect(await db.conversationTag.count({ where: { resource: 'task', resourceId: task.id } })).toBe(
    0,
  );
  expect((await db.actionItem.findUniqueOrThrow({ where: { id: item.id } })).title).toBe('Rooms');
  expect((await db.actionItem.findUniqueOrThrow({ where: { id: item.id } })).taskId).toBeNull();
  expect(existsSync(files)).toBe(false);
  expect(existsSync(path.join(folder, 'trash', 'tasks', String(task.id), 'notes.md'))).toBe(true);

  const next = await addTask({ title: 'Next' });
  expect(next.id).toBeGreaterThan(other.id);
});

test('only the app changes or deletes a task', async () => {
  const task = await addTask({ title: 'Plan the offsite' });
  const { token } = await startRun({ taskId: task.id });
  await fails(
    { method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { title: 'x' }, as: { run: token } },
    403,
  );
  await fails({ method: 'DELETE', url: `/api/tasks/${task.id}`, as: { run: token } }, 403);
  await fails({ method: 'POST', url: '/api/tasks', payload: { title: 'x' }, as: 'anyone' }, 403);
});
