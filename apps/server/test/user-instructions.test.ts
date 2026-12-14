// The prompts the user can read in Settings, and the instructions they add to them: after the built-in prompts,
// and before the drafts-only rules, which still come last on every run.
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { BuiltInPrompt, Settings } from '@duet-lite/contract/types';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { findTask, taskSetting } from '../src/modules/runs/task-context.ts';
import { template } from '../src/runner/prompts.ts';
import { withPolicy } from '../src/runner/safety.ts';
import { userInstructions } from '../src/runner/user-instructions.ts';
import { runnerDatabase } from './runner-helpers.ts';

const { config, db, folder } = await runnerDatabase();
const tokens = new Tokens();
const app = await buildServer(config, db, { tokens });
beforeAll(() => app.ready());
afterAll(() => app.close());

const host = { host: 'localhost:4320' };
const asApp = { ...host, 'x-duet-token': tokens.app };

test('lists every built-in prompt as written, the drafts-only rules included', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/built-in-prompts', headers: host });
  expect(response.statusCode).toBe(200);
  const prompts = response.json<BuiltInPrompt[]>();
  const named = (name: string) => prompts.find((prompt) => prompt.name === name);
  expect(named('policy/system')).toEqual({
    name: 'policy/system',
    area: 'policy',
    text: template('policy/system'),
  });
  expect(named('task/plan')?.area).toBe('task');
  expect(named('conversation/system')?.area).toBe('conversation');
  expect(named('meeting/summary')?.area).toBe('meeting');
  expect(named('user/instructions')?.area).toBe('user');
});

test('instructions are saved with the settings, and only the app may change them', async () => {
  const payload = { taskInstructions: 'Put each step’s owner in bold.' };
  const refused = await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    headers: host,
    payload,
  });
  expect(refused.statusCode).toBe(403);
  const saved = await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    headers: asApp,
    payload,
  });
  expect(saved.json<Settings>()).toMatchObject({
    taskInstructions: 'Put each step’s owner in bold.',
    conversationInstructions: '',
    meetingInstructions: '',
  });
});

test('a task’s run gets them after the built-in prompts and before the drafts-only rules', async () => {
  const task = await db.task.create({ data: { title: 'Book the venue', cwd: folder } });
  const found = await findTask(db, task.id);
  if (!found) throw new Error('The task should be there.');
  const system = withPolicy((await taskSetting(config, db, found)).systemPrompt);
  const documents = system.indexOf('This task has a documents folder');
  const mine = system.indexOf('Put each step’s owner in bold.');
  const policy = system.indexOf(template('policy/system'));
  expect(documents).toBeGreaterThan(-1);
  expect(mine).toBeGreaterThan(documents);
  expect(policy).toBeGreaterThan(mine);
  expect(system.endsWith(template('policy/system'))).toBe(true);
  expect(system).toContain("## The user's own instructions");
});

test('each place gets only its own, and none when they’re blank', async () => {
  await db.settings.update({
    where: { id: 1 },
    data: { taskInstructions: '  ', meetingInstructions: 'Keep summaries under a page.' },
  });
  expect(await userInstructions(db, 'task')).toBeNull();
  expect(await userInstructions(db, 'conversation')).toBeNull();
  expect(await userInstructions(db, 'meeting')).toContain('Keep summaries under a page.');
});
