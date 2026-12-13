// What every run on a task is told about it, and which session it carries on.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { Run } from '@duet-lite/contract/types';
import { toRun } from '../src/modules/runs/runs.repository.ts';
import { findTask, FRESH_START, sessionOf, taskSetting } from '../src/modules/runs/task-context.ts';
import { runnerDatabase } from './runner-helpers.ts';

const { config, db, folder, agentId } = await runnerDatabase();

const context = path.join(folder, 'reference');
mkdirSync(context);
writeFileSync(path.join(context, 'last-year.md'), 'We went to the lake.');
const project = await db.project.create({
  data: { key: 'OFF', title: 'Offsite', brief: 'Two days, 20 people.', contextFolder: context },
});
await db.settings.create({
  data: { aboutMe: 'I prefer short drafts.', isMemoryAutoSaveOn: false },
});
await db.memory.create({ data: { title: 'Budget owner is Priya', body: '', kind: 'fact' } });
const task = await db.task.create({
  data: { title: 'Book the venue', cwd: folder, projectId: project.id },
});
const other = await db.task.create({
  data: {
    title: 'Order shirts',
    description: 'Sizes in the sheet.',
    cwd: folder,
    projectId: project.id,
  },
});
await db.taskLink.create({ data: { taskId: other.id, relatedTaskId: task.id } });

test('a run on a task is told about it, its project, memory, related TODOs and documents', async () => {
  const found = await findTask(db, task.id);
  if (!found) throw new Error('The task should be there.');
  const setting = await taskSetting(config, db, found);
  const prompt = setting.systemPrompt;
  const order = [
    `This conversation is about TODO #${task.id} on the user's list in duet-lite.`,
    '## Project OFF: Offsite (active)',
    'Two days, 20 people.',
    '- last-year.md',
    `- #${other.id} [open] Order shirts`,
    'I prefer short drafts.',
    'Budget owner is Priya',
    // Auto-save is off.
    'Saving to memory is turned off',
    `- #${other.id} [open] Order shirts — Sizes in the sheet. (folder: ${folder}/tasks/${other.id})`,
    "## Adding TODOs to the user's list",
    '## How your replies are shown',
    `This task has a documents folder: ${folder}/tasks/${task.id}`,
  ];
  let at = -1;
  for (const text of order) {
    const found = prompt.indexOf(text, at + 1);
    expect(found, text).toBeGreaterThan(at);
    at = found;
  }
  expect(setting.addDirs).toEqual([`${folder}/tasks/${task.id}`, context]);
});

test('a run carries on the agent’s latest session, until a fresh one starts it anew from a handoff', async () => {
  const run = async (data: { kind: string; status: string; sessionId?: string }) =>
    toRun(await db.run.create({ data: { agentId, taskId: task.id, ...data } }));
  const next = (): Promise<Run> => run({ kind: 'reply', status: 'queued' });

  expect(await sessionOf(db, await next(), { taskId: task.id })).toEqual({
    sessionId: null,
    handoff: '',
  });
  await run({ kind: 'plan', status: 'done', sessionId: 'sess-a' });
  // A failed run's session may not exist, so the one before it carries on.
  await run({ kind: 'reply', status: 'failed', sessionId: 'sess-broken' });
  expect(await sessionOf(db, await next(), { taskId: task.id })).toEqual({
    sessionId: 'sess-a',
    handoff: '',
  });

  const fresh = await run({ kind: 'fresh', status: 'done', sessionId: 'sess-a' });
  const conversation = await db.conversation.create({ data: { taskId: task.id } });
  await db.message.create({
    data: {
      conversationId: conversation.id,
      author: 'agent',
      runId: fresh.id,
      kind: 'status',
      body: `${FRESH_START}\n\nThe venue is booked.`,
    },
  });
  expect(await sessionOf(db, await next(), { taskId: task.id })).toEqual({
    sessionId: null,
    handoff: 'The venue is booked.',
  });
});
