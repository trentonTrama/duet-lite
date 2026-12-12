// What a run may change (safety rule 3 in #13). Protected: a human reviews every change (CLAUDE.md).
import { expect, test } from 'vitest';
import { mayChange, type Owner } from '../src/http/run-scope.ts';
import { runnerDatabase } from './runner-helpers.ts';

const { db, agentId, task } = await runnerDatabase();
const venue = await task('Book the offsite venue');
const agenda = await task('Plan the offsite agenda');
const meeting = await db.meeting.create({
  data: { title: 'Offsite planning sync' },
});
const lunch = await db.conversation.create({ data: { title: 'Lunch spots' } });
const ideas = await db.conversation.create({ data: { title: 'Offsite ideas', taskId: venue.id } });

const run = async (
  data: { taskId?: number; meetingId?: number; conversationId?: number },
  status = 'running',
) =>
  ({
    kind: 'run',
    runId: (await db.run.create({ data: { agentId, kind: 'reply', status, ...data } })).id,
  }) as const;

const allowed = (caller: Parameters<typeof mayChange>[1], owner: Owner) =>
  mayChange(db, caller, owner).then(
    () => true,
    (error: unknown) => {
      expect(error).toMatchObject({ status: 403 });
      return false;
    },
  );

test('the app may change anything; someone without a token, nothing', async () => {
  expect(await allowed({ kind: 'app' }, { taskId: venue.id })).toBe(true);
  expect(await allowed({ kind: 'app' }, {})).toBe(true);
  expect(await allowed({ kind: 'anyone' }, { taskId: venue.id })).toBe(false);
});

test('a run on a task changes that task and what belongs to it, and nothing else', async () => {
  const onVenue = await run({ taskId: venue.id });
  expect(await allowed(onVenue, { taskId: venue.id })).toBe(true);
  // Its conversations are the task's.
  expect(await allowed(onVenue, { taskId: venue.id, conversationId: ideas.id })).toBe(true);
  expect(await allowed(onVenue, { taskId: agenda.id })).toBe(false);
  expect(await allowed(onVenue, { conversationId: lunch.id })).toBe(false);
  expect(await allowed(onVenue, { meetingId: meeting.id })).toBe(false);
  // Nothing in particular, such as a project or the settings, isn't a run's.
  expect(await allowed(onVenue, {})).toBe(false);
  expect(await allowed(onVenue, { taskId: null, meetingId: null })).toBe(false);
});

test('a run on a meeting or a standalone conversation changes only that', async () => {
  const onMeeting = await run({ meetingId: meeting.id });
  expect(await allowed(onMeeting, { meetingId: meeting.id })).toBe(true);
  expect(await allowed(onMeeting, { taskId: venue.id })).toBe(false);
  const onLunch = await run({ conversationId: lunch.id });
  expect(await allowed(onLunch, { conversationId: lunch.id })).toBe(true);
  // A conversation tagged with a task only lets its agents read the task.
  expect(await allowed(onLunch, { taskId: venue.id })).toBe(false);
  expect(await allowed(onLunch, { taskId: venue.id, conversationId: ideas.id })).toBe(false);
});

test('a run that has ended, or that never was, changes nothing', async () => {
  for (const status of ['done', 'failed', 'stopped', 'interrupted', 'queued']) {
    expect(
      await allowed(await run({ taskId: venue.id }, status), { taskId: venue.id }),
      status,
    ).toBe(false);
  }
  expect(await allowed({ kind: 'run', runId: 99_999 }, { taskId: venue.id })).toBe(false);
});
