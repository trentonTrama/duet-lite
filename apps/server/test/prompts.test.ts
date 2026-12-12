// Saved prompts, and the starters a new database gets.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { ServerEvent } from '@duet-lite/contract/types';
import { zPrompt } from '@duet-lite/contract/zod';
import { Events } from '../src/http/events.ts';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { addStarterPromptsOnce } from '../src/modules/prompts/starters.ts';
import { testDatabase } from './database.ts';

const { config, db } = await testDatabase();
const tokens = new Tokens();
const runToken = tokens.startRun(7);
const sent: ServerEvent[] = [];
const events = new Events();
events['send'] = (event: ServerEvent) => sent.push(event);
const app = await buildServer(config, db, { tokens, events });
beforeAll(() => app.ready());
afterAll(() => app.close());

type As = 'app' | 'run' | 'anyone';
function call(options: InjectOptions & { as?: As }) {
  const { as = 'app', headers, ...rest } = options;
  const credentials =
    as === 'app'
      ? { 'x-duet-token': tokens.app }
      : as === 'run'
        ? { authorization: `Bearer ${runToken}` }
        : {};
  return app.inject({ ...rest, headers: { host: 'localhost:4320', ...credentials, ...headers } });
}
const add = (payload: object, as: As = 'app') =>
  call({ method: 'POST', url: '/api/prompts', payload, as });

test('a new database starts with the three starters, once', async () => {
  expect(await addStarterPromptsOnce(db)).toBe(true);
  // The next start, or after the user deletes one: never again.
  expect(await addStarterPromptsOnce(db)).toBe(false);
  await db.prompt.deleteMany();
  expect(await addStarterPromptsOnce(db)).toBe(false);
  expect(await db.prompt.count()).toBe(0);
  await db.settings.deleteMany();
  expect(await addStarterPromptsOnce(db)).toBe(true);
  const prompts = zPrompt.array().parse((await call({ url: '/api/prompts', as: 'anyone' })).json());
  expect(prompts.map(({ title, icon, place }) => ({ title, icon, place }))).toEqual([
    { title: 'After a meeting', icon: '📝', place: 'new-task' },
    { title: 'Draft a reply', icon: '✉️', place: 'task' },
    { title: 'Dig deeper', icon: '🔎', place: 'task' },
  ]);
  expect(prompts.map((prompt) => prompt.question === null)).toEqual([false, false, true]);
  // Drafts only, like every run: the two that write a message say not to send it.
  const drafting = prompts.filter((prompt) => /\bdraft\b/i.test(prompt.instructions));
  expect(drafting).toHaveLength(2);
  for (const prompt of drafting) expect(prompt.instructions).toMatch(/don't send it/i);
});

test('adds a prompt with the defaults the spec gives', async () => {
  const response = await add({
    title: ' Plan my day ',
    instructions: 'What should I work on today?',
  });
  expect(response.statusCode).toBe(201);
  const prompt = zPrompt.parse(response.json());
  expect(prompt).toMatchObject({
    title: 'Plan my day',
    instructions: 'What should I work on today?',
    icon: '⚡',
    place: 'new-task',
    question: null,
    cwd: null,
  });
  expect(sent.at(-1)).toMatchObject({ change: 'created', resource: 'prompt', id: prompt.id });
});

test('keeps one emoji for the icon, and a blank question is none', async () => {
  const prompt = zPrompt.parse(
    (await add({ title: 'Pair', instructions: 'x', icon: ' 👩‍💻🎉 ', question: '  ' })).json(),
  );
  expect(prompt).toMatchObject({ icon: '👩‍💻', question: null });
  expect((await add({ title: 'Blank', instructions: 'x', icon: ' ' })).json()).toMatchObject({
    icon: '⚡',
  });
});

test('refuses a blank title or instructions, a folder that isn’t there, and callers other than the app', async () => {
  expect((await add({ title: ' ', instructions: 'x' })).statusCode).toBe(400);
  expect((await add({ title: 'x', instructions: ' ' })).statusCode).toBe(400);
  expect((await add({ title: 'x' })).statusCode).toBe(400);
  expect((await add({ title: 'x', instructions: 'x', place: 'elsewhere' })).statusCode).toBe(400);
  const missing = path.join(mkdtempSync(path.join(tmpdir(), 'duet-prompt-')), 'gone');
  expect((await add({ title: 'x', instructions: 'x', cwd: missing })).statusCode).toBe(400);
  expect((await add({ title: 'x', instructions: 'x' }, 'run')).statusCode).toBe(403);
});

test('changes only what is sent, and deletes', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'duet-prompt-'));
  const prompt = zPrompt.parse(
    (
      await add({
        title: 'Weekly review',
        instructions: 'Review my week.',
        question: 'Which week?',
      })
    ).json(),
  );
  const url = `/api/prompts/${prompt.id}`;
  const changed = await call({ method: 'PATCH', url, payload: { question: null, cwd: folder } });
  expect(changed.statusCode).toBe(200);
  expect(changed.json()).toMatchObject({
    title: 'Weekly review',
    instructions: 'Review my week.',
    question: null,
    cwd: folder,
  });
  expect(sent.at(-1)).toMatchObject({ change: 'updated', resource: 'prompt', id: prompt.id });
  expect(
    (await call({ method: 'PATCH', url, payload: { title: 'x' }, as: 'run' })).statusCode,
  ).toBe(403);

  expect((await call({ url, as: 'anyone' })).statusCode).toBe(200);
  expect((await call({ method: 'DELETE', url, as: 'run' })).statusCode).toBe(403);
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(204);
  expect(sent.at(-1)).toMatchObject({ change: 'deleted', resource: 'prompt', id: prompt.id });
  expect((await call({ url })).statusCode).toBe(404);
  expect((await call({ method: 'PATCH', url, payload: { title: 'x' } })).statusCode).toBe(404);
  expect((await call({ method: 'DELETE', url })).statusCode).toBe(404);
});

test('deleting a prompt keeps the tasks it made', async () => {
  const prompt = zPrompt.parse((await add({ title: 'Made a task', instructions: 'x' })).json());
  const task = await db.task.create({ data: { title: 't', cwd: '/work', promptId: prompt.id } });
  await call({ method: 'DELETE', url: `/api/prompts/${prompt.id}` });
  expect(await db.task.findUnique({ where: { id: task.id } })).toMatchObject({ promptId: null });
});

test('keeps instructions as written, indentation and all', async () => {
  const instructions = '    npm test\n\nThen tell me what failed.';
  expect((await add({ title: 'Tests', instructions })).json()).toMatchObject({ instructions });
});
