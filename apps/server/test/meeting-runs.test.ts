// Claude's runs on a meeting: its agenda, prep and summary, each posted in its stage's conversation, in one
// session on the meeting. With a scripted CLI: never a real, billed run.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, expect, test } from 'vitest';
import type { Run } from '@duet-lite/contract/types';
import { buildServer } from '../src/http/server.ts';
import { Tokens } from '../src/http/tokens.ts';
import { CLEAN_SKILL } from '../src/modules/runs/meeting-context.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const { config, db } = await runnerDatabase();
const tokens = new Tokens();
const events = new RecordingEvents();
const cli = scriptedCli();
const runner = new Runner({ config, db, events, tokens, cli });
const app = await buildServer(config, db, { tokens, events, runner });
afterAll(() => app.close());

async function call<T>(options: InjectOptions, status = 200): Promise<T> {
  const headers = { host: 'localhost:4320', 'x-duet-token': tokens.app };
  const response = await app.inject({ ...options, headers });
  expect(response.statusCode, response.body).toBe(status);
  return response.json<T>();
}
const startRun = (meetingId: number, payload: object, status = 201) =>
  call<Run>({ method: 'POST', url: `/api/meetings/${String(meetingId)}/runs`, payload }, status);
const flag = (index: number, name: string) => {
  const args = cli.runs[index]?.options.args ?? [];
  return args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
};
const messagesIn = (conversationId: number | null) =>
  db.message.findMany({ where: { conversationId: conversationId ?? 0 }, orderBy: { id: 'asc' } });

const activityOf = async (runId: number) =>
  (await db.run.findUniqueOrThrow({ where: { id: runId } })).activity;

async function answer(index: number, text: string, sessionId: string) {
  await cli.started(index + 1);
  cli.runs[index]?.write({ type: 'system', subtype: 'init', session_id: sessionId });
  cli.runs[index]?.write({ type: 'result', result: text, is_error: false, session_id: sessionId });
  cli.runs[index]?.exit(0);
  await runner.idle();
}

const project = await db.project.create({
  data: { key: 'BUD', title: 'Budget 2027', brief: 'Keep spending flat. Priya signs off.' },
});
const series = await db.meetingSeries.create({ data: { title: 'Budget review' } });
const hour = (day: number, h: number) => new Date(Date.UTC(2027, 2, day, h));
const meeting = await db.meeting.create({
  data: {
    title: 'Budget review',
    startsAt: hour(10, 15),
    endsAt: hour(10, 16),
    seriesId: series.id,
    projectId: project.id,
    organizer: 'Priya Shah',
    attendees: [
      { name: 'Priya Shah', email: 'priya@example.com', isSelf: false, response: 'accepted' },
      { name: 'Alex Kim', email: 'alex@example.com', isSelf: true, response: null },
    ],
  },
});

test('prep posts what the user asked, and runs with the meeting, its project and its documents', async () => {
  const at = cli.runs.length;
  const run = await startRun(meeting.id, { kind: 'prep', instructions: 'Bring the Q1 numbers.' });
  expect(run).toMatchObject({ kind: 'prep', meetingId: meeting.id, taskId: null, trigger: 'user' });
  const [asked] = await messagesIn(run.conversationId);
  expect(asked).toMatchObject({
    author: 'user',
    body: 'Prepare for this meeting.\n\nBring the Q1 numbers.',
  });

  await cli.started(at + 1);
  expect(flag(at, '-p')).toContain('Help me prepare for this meeting.');
  expect(flag(at, '-p')).toContain('My notes on this:\nBring the Q1 numbers.');
  const system = flag(at, '--append-system-prompt') ?? '';
  expect(system).toContain('This conversation is about a meeting on the user');
  expect(system).toContain('## Meeting: Budget review');
  expect(system).toContain('- I am: Alex Kim alex@example.com');
  expect(system).toContain('- Alex Kim <alex@example.com> (me)');
  expect(system).toContain('### Project brief\nKeep spending flat. Priya signs off.');
  const folder = path.join(config.dataFolder, 'meetings', String(meeting.id));
  expect(system).toContain(`documents folder: ${folder}`);
  const args = cli.runs[at]?.options.args ?? [];
  expect(args).toContain(folder);
  expect(args).toContain(CLEAN_SKILL);
  // A run token, and the drafts-only layers, as for every run.
  expect(cli.runs[at]?.options.env.DUET_RUN_TOKEN).toBeTruthy();
  expect(flag(at, '--settings')).toContain('drafts-only');

  await answer(at, 'Know the Q1 overspend going in.', 'sess-budget');
  const said = await messagesIn(run.conversationId);
  expect(said.at(-1)).toMatchObject({ author: 'agent', runId: run.id, kind: 'message' });
});

test('the agenda is drafted, then revised with what the user asked, in the same session', async () => {
  const at = cli.runs.length;
  const drafted = await startRun(meeting.id, { kind: 'agenda' });
  await cli.started(at + 1);
  expect(flag(at, '-p')).toContain('60');
  expect(flag(at, '--resume')).toBe('sess-budget');
  expect(await activityOf(drafted.id)).toBe('Drafting the agenda…');
  await answer(at, 'Drafted.', 'sess-budget');

  await db.agenda.create({ data: { meetingId: meeting.id, goal: 'Agree the budget' } });
  const revised = await startRun(meeting.id, {
    kind: 'agenda',
    instructions: 'Keep it to 30 minutes',
  });
  // The one for getting ready.
  expect(revised.conversationId).toBe(drafted.conversationId);
  const said = await messagesIn(revised.conversationId);
  expect(said.map((m) => m.body)).toContain('Improve the agenda: Keep it to 30 minutes');
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toContain('Keep it to 30 minutes');
  expect(await activityOf(revised.id)).toBe('Revising the agenda…');
  await answer(at + 1, 'Revised.', 'sess-budget');
});

test('a summary finds the transcript, or works from the one saved, and knows the user’s TODOs', async () => {
  const todo = await db.task.create({
    data: { title: 'Send the Q1 report', cwd: config.defaultCwd },
  });
  const at = cli.runs.length;
  await startRun(meeting.id, { kind: 'summary' });
  await cli.started(at + 1);
  expect(flag(at, '-p')).toContain('Find the transcript, recording or notes.');
  expect(flag(at, '-p')).toContain(`#${String(todo.id)} [open] Send the Q1 report`);
  expect(flag(at, '-p')).toContain(path.join(CLEAN_SKILL, 'SKILL.md'));
  await answer(at, 'Summarized.', 'sess-budget');

  await db.document.create({
    data: {
      meetingId: meeting.id,
      name: 'transcript-raw.md',
      path: `meetings/${String(meeting.id)}/transcript-raw.md`,
    },
  });
  await startRun(meeting.id, { kind: 'summary' });
  await cli.started(at + 2);
  expect(flag(at + 1, '-p')).toContain('It was pulled before and saved as `transcript-raw.md`');
  await answer(at + 1, 'Summarized again.', 'sess-budget');
});

test('a summary run leaves TODOs to the user, and comments on the agenda without setting off a reply', async () => {
  const agenda = await db.agenda.findFirstOrThrow({ where: { meetingId: meeting.id } });
  const item = await db.agendaItem.create({
    data: { agendaId: agenda.id, title: 'Travel', position: 1 },
  });
  const at = cli.runs.length;
  const run = await startRun(meeting.id, { kind: 'summary' });
  await cli.started(at + 1);
  const prompt = flag(at, '-p') ?? '';
  expect(prompt).toContain("**Don't add any TODOs.**");
  expect(prompt).not.toContain('/api/tasks');

  // The calls the prompt gives, with the run's own token.
  const headers = {
    host: 'localhost:4320',
    authorization: `Bearer ${cli.runs[at]?.options.env.DUET_RUN_TOKEN ?? ''}`,
  };
  const note = await app.inject({
    method: 'POST',
    url: `/api/meetings/${String(meeting.id)}/conversations`,
    headers,
    payload: {
      title: 'Travel is cut by 10%',
      kind: 'note',
      body: 'Priya agreed.',
      tags: [{ resource: 'agenda-item', resourceId: item.id }],
    },
  });
  expect(note.statusCode, note.body).toBe(201);
  expect(note.json()).toMatchObject({ meetingId: meeting.id, isUnread: true, activeRunId: null });
  const unplanned = await app.inject({
    method: 'POST',
    url: `/api/agendas/${String(agenda.id)}/agenda-items`,
    headers,
    payload: { title: 'Office move', notes: 'Not planned: it waits for June.', isDone: true },
  });
  expect(unplanned.statusCode, unplanned.body).toBe(201);
  expect(unplanned.json()).toMatchObject({ position: 2, isDone: true });

  // The action items' conversation, and a later summary adding to it.
  const agreed = await db.actionItem.create({ data: { agendaId: agenda.id, title: 'Cut it' } });
  const started = await app.inject({
    method: 'POST',
    url: `/api/meetings/${String(meeting.id)}/conversations`,
    headers,
    payload: {
      title: 'Action items',
      kind: 'note',
      body: 'Cut it: Priya.',
      tags: [{ resource: 'action-item', resourceId: agreed.id }],
    },
  });
  expect(started.statusCode, started.body).toBe(201);
  const added = await app.inject({
    method: 'POST',
    url: `/api/conversations/${String(started.json<{ id: number }>().id)}/messages`,
    headers,
    payload: { kind: 'note', body: 'Nothing else is new.' },
  });
  expect(added.statusCode, added.body).toBe(201);

  await answer(at, 'Summarized.', 'sess-budget');
  // Nobody answered the notes: the summary is still the last run.
  const last = await db.run.findFirstOrThrow({ orderBy: { id: 'desc' } });
  expect(last.id).toBe(run.id);
});

test('the next meeting in the series hears how the last one went', async () => {
  const next = await db.meeting.create({
    data: {
      title: 'Budget review',
      startsAt: hour(17, 15),
      endsAt: hour(17, 16),
      seriesId: series.id,
    },
  });
  const folder = path.join(config.dataFolder, 'meetings', String(meeting.id));
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'summary.md'), 'We cut travel by 10%.\n');
  const task = await db.task.create({
    data: { title: 'Cut travel spend', cwd: config.defaultCwd },
  });
  const agenda = await db.agenda.findFirstOrThrow({ where: { meetingId: meeting.id } });
  await db.actionItem.create({
    data: { agendaId: agenda.id, title: 'Cut travel', taskId: task.id },
  });

  const at = cli.runs.length;
  await startRun(next.id, { kind: 'prep' });
  await cli.started(at + 1);
  const prompt = flag(at, '-p') ?? '';
  expect(prompt).toContain('## Earlier meetings in this series');
  expect(prompt).toContain('We cut travel by 10%.');
  expect(prompt).toContain(`  - #${String(task.id)} [open] Cut travel spend`);
  // A session of its own: not the other meeting's.
  expect(flag(at, '--resume')).toBeUndefined();
  await answer(at, 'Ready.', 'sess-next');
});

test('the agenda is drafted in a conversation of its own, not inside the user’s question', async () => {
  const asked = await db.meeting.create({
    data: {
      title: 'Planning',
      startsAt: hour(20, 15),
      endsAt: hour(20, 16),
      conversations: { create: { title: 'Who is coming?' } },
    },
    include: { conversations: true },
  });
  const at = cli.runs.length;
  const drafted = await startRun(asked.id, { kind: 'agenda' });
  await answer(at, 'Drafted.', 'sess-planning');
  expect(drafted.conversationId).not.toBe(asked.conversations[0]?.id);
  const made = await db.conversation.findUniqueOrThrow({
    where: { id: drafted.conversationId ?? 0 },
  });
  expect(made).toMatchObject({ meetingId: asked.id, title: 'Agenda and prep' });
  // Getting ready goes on in the same one.
  const prepared = await startRun(asked.id, { kind: 'prep' });
  await answer(at + 1, 'Ready.', 'sess-planning');
  expect(prepared.conversationId).toBe(drafted.conversationId);
  // What came of the meeting has its own, and so does summarizing it again.
  const summarized = await startRun(asked.id, { kind: 'summary' });
  await answer(at + 2, 'Summarized.', 'sess-planning');
  expect(summarized.conversationId).not.toBe(drafted.conversationId);
  expect(
    await db.conversation.findUniqueOrThrow({ where: { id: summarized.conversationId ?? 0 } }),
  ).toMatchObject({ title: 'Summary' });
  const again = await startRun(asked.id, { kind: 'summary' });
  await answer(at + 3, 'Summarized again.', 'sess-planning');
  expect(again.conversationId).toBe(summarized.conversationId);
  // All in one session, so each still knows what the others said.
  expect(flag(at + 2, '--resume')).toBe('sess-planning');
});

test('a conversation from before each stage had its own keeps its posts, and gets no more of another stage', async () => {
  const old = (kinds: string[]) =>
    db.meeting
      .create({
        data: {
          title: 'Old times',
          startsAt: hour(21, 15),
          endsAt: hour(21, 16),
          conversations: { create: { title: 'Agenda, prep and summary' } },
        },
        include: { conversations: true },
      })
      .then(async (made) => {
        const conversationId = made.conversations[0]?.id ?? 0;
        const { id: agentId } = await db.agent.findFirstOrThrow({ orderBy: { id: 'asc' } });
        for (const kind of kinds) {
          await db.run.create({
            data: {
              agentId,
              kind,
              status: 'done',
              trigger: 'user',
              meetingId: made.id,
              conversationId,
            },
          });
        }
        return { meetingId: made.id, conversationId };
      });
  const titleOf = async (id: number | null) =>
    (await db.conversation.findUniqueOrThrow({ where: { id: id ?? 0 } })).title;

  // Only prepared for: it goes on as the stage it is.
  const at = cli.runs.length;
  const prepared = await old(['prep']);
  const more = await startRun(prepared.meetingId, { kind: 'prep' });
  await answer(at, 'Ready.', 'sess-old-1');
  expect(more.conversationId).toBe(prepared.conversationId);
  expect(await titleOf(more.conversationId)).toBe('Agenda and prep');

  // Both stages in it: it stays as it was.
  const mixed = await old(['prep', 'summary']);
  const summarized = await startRun(mixed.meetingId, { kind: 'summary' });
  await answer(at + 1, 'Summarized.', 'sess-old-2');
  expect(summarized.conversationId).not.toBe(mixed.conversationId);
  expect(await titleOf(mixed.conversationId)).toBe('Agenda, prep and summary');
});

test('refuses a meeting that isn’t there', async () => {
  await startRun(999, { kind: 'prep' }, 404);
});

test('the summary a run writes is listed as the meeting’s summary, which its tab shows', async () => {
  const held = await db.meeting.create({
    data: { title: 'Venue review', startsAt: hour(11, 15), endsAt: hour(11, 16) },
  });
  const at = cli.runs.length;
  await startRun(held.id, { kind: 'summary' });
  await cli.started(at + 1);
  const folder = path.join(config.dataFolder, 'meetings', String(held.id));
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'transcript.md'), 'Sam: Lisbon?');
  writeFileSync(path.join(folder, 'summary.md'), 'We picked Lisbon.');
  await answer(at, 'Summarized.', 'sess-venue');
  const listed = await call<{ name: string; kind: string }[]>({
    method: 'GET',
    url: `/api/meetings/${String(held.id)}/documents`,
  });
  expect(Object.fromEntries(listed.map((d) => [d.name, d.kind]))).toEqual({
    'summary.md': 'summary',
    'transcript.md': 'transcript',
  });
});
