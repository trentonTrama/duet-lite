// Which documents a run wrote: `Run.changedDocumentIds`, for the chips under its reply.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { Tokens } from '../src/http/tokens.ts';
import { runOwner } from '../src/modules/documents/run-documents.ts';
import { Runner } from '../src/runner/runner.ts';
import { RecordingEvents, runnerDatabase, scriptedCli } from './runner-helpers.ts';

test('a run records the documents it added and changed, and only those', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const events = new RecordingEvents();
  const cli = scriptedCli();
  const runner = new Runner({ config, db, tokens: new Tokens(), events, cli });
  runner.register('plan', {
    prepare: () =>
      Promise.resolve({
        prompt: 'Compare three venues.',
        systemPrompt: 'You are helping with a TODO.',
        cwd: folder,
        resumeSessionId: null,
        addDirs: [],
        activity: 'Planning…',
      }),
  });
  const { id: taskId } = await task('Compare three venues');
  const taskFolder = path.join(folder, 'tasks', String(taskId));
  mkdirSync(taskFolder, { recursive: true });
  const kept = path.join(taskFolder, 'brief.md');
  const edited = path.join(taskFolder, 'notes.md');
  writeFileSync(kept, 'The brief');
  writeFileSync(edited, 'First notes');
  const record = (name: string) =>
    db.document.create({
      data: { taskId, name, path: `tasks/${String(taskId)}/${name}`, size: 9 },
    });
  await record('brief.md');
  const notes = await record('notes.md');

  const added = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  // What Claude writes while it works: a change, a new file in a subfolder, and an editor's backup.
  writeFileSync(edited, 'First notes, and what the venues said');
  mkdirSync(path.join(taskFolder, 'drafts'));
  writeFileSync(path.join(taskFolder, 'drafts', 'report.md'), '# Three venues');
  writeFileSync(path.join(taskFolder, 'notes.md~'), 'backup');
  cli.runs[0]?.succeed();
  await runner.idle();

  const report = await db.document.findFirstOrThrow({
    where: { taskId, name: 'drafts/report.md' },
  });
  const run = await db.run.findUniqueOrThrow({ where: { id: added.id } });
  expect(run.status).toBe('done');
  expect(run.changedDocumentIds).toEqual([report.id, notes.id]);
  // The app hears of the new document, saved before the run that wrote it ends.
  expect(events.sent).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ change: 'created', resource: 'document', id: report.id }),
    ]),
  );
});

test('a run that writes nothing records nothing', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  runner.register('plan', {
    prepare: () =>
      Promise.resolve({
        prompt: 'Think about it.',
        systemPrompt: 'You are helping with a TODO.',
        cwd: folder,
        resumeSessionId: null,
        addDirs: [],
        activity: 'Thinking…',
      }),
  });
  const { id: taskId } = await task('Think about the offsite');
  const added = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  cli.runs[0]?.succeed();
  await runner.idle();
  expect((await db.run.findUniqueOrThrow({ where: { id: added.id } })).changedDocumentIds).toEqual(
    [],
  );
});

test('a run on a TODO’s or a meeting’s conversation writes in theirs', () => {
  expect(runOwner({ taskId: 3, meetingId: null, conversationId: 5 })).toEqual({
    taskId: 3,
    meetingId: null,
    conversationId: null,
  });
  expect(runOwner({ taskId: null, meetingId: 1, conversationId: 5 })).toEqual({
    taskId: null,
    meetingId: 1,
    conversationId: null,
  });
  expect(runOwner({ taskId: null, meetingId: null, conversationId: 5 })).toEqual({
    taskId: null,
    meetingId: null,
    conversationId: 5,
  });
  expect(runOwner({ taskId: null, meetingId: null, conversationId: null })).toBeNull();
});
