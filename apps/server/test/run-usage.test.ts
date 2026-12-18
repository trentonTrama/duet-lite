// What each run used and cost, saved on the run: its own share, though the CLI reports the whole session's.
import { expect, test } from 'vitest';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import type { RunWork } from '../src/runner/work.ts';
import { RecordingEvents, eventually, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const MODEL = 'claude-sonnet-5-5';

const turn = (id: string, usage: object) => ({
  type: 'assistant',
  session_id: 'sess-1',
  message: { id, model: MODEL, usage, content: [{ type: 'text', text: 'Working.' }] },
});

const result = (cost: number, input: number, output: number, read: number, write: number) => ({
  type: 'result',
  session_id: 'sess-1',
  result: 'Done.',
  is_error: false,
  total_cost_usd: cost,
  modelUsage: {
    [MODEL]: {
      inputTokens: input,
      outputTokens: output,
      cacheReadInputTokens: read,
      cacheCreationInputTokens: write,
      costUSD: cost,
    },
  },
});

async function setUp(finish?: RunWork['finish']) {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  // The first run starts the session; the rest carry it on.
  let started = 0;
  const work: RunWork = {
    prepare: () =>
      Promise.resolve({
        prompt: 'Find three venues for the offsite.',
        systemPrompt: '',
        cwd: folder,
        resumeSessionId: started++ === 0 ? null : 'sess-1',
        addDirs: [],
        activity: 'Planning…',
      }),
    finish,
  };
  runner.register('plan', work);
  const { id: taskId } = await task('Book the offsite venue');
  const run = async (script: (write: (event: object) => void) => void) => {
    const count = cli.runs.length + 1;
    const added = await runner.add({ agentId, kind: 'plan', taskId });
    await cli.started(count);
    const scripted = cli.runs.at(-1);
    if (!scripted) throw new Error('No run started.');
    script((event) => {
      scripted.write(event);
    });
    scripted.exit(0);
    await runner.idle();
    return db.run.findUniqueOrThrow({ where: { id: added.id } });
  };
  return { db, cli, runner, agentId, taskId, run };
}

test('a run keeps its own tokens and cost, and what picking up the session cost', async () => {
  const { run } = await setUp();
  const first = await run((write) => {
    write(
      turn('m1', { input_tokens: 15, output_tokens: 500, cache_creation_input_tokens: 20_000 }),
    );
    write(result(0.09, 15, 500, 0, 20_000));
  });
  expect(first).toMatchObject({
    costUsd: 0.09,
    usage: [
      {
        model: MODEL,
        inputTokens: 15,
        outputTokens: 500,
        cacheReadTokens: 0,
        cacheWriteTokens: 20_000,
        costUsd: 0.09,
      },
    ],
    resume: null,
  });

  // The CLI carried on from the first run's totals: the second run's own cost is what's added.
  const second = await run((write) => {
    write(turn('m2', { input_tokens: 5, output_tokens: 100, cache_read_input_tokens: 20_400 }));
    write(result(0.11, 20, 600, 20_400, 20_000));
  });
  expect(second.costUsd).toBeCloseTo(0.02, 6);
  expect(second.usage).toEqual([
    {
      model: MODEL,
      inputTokens: 5,
      outputTokens: 100,
      cacheReadTokens: 20_400,
      cacheWriteTokens: 0,
      costUsd: 0.02,
    },
  ]);
  expect(second.resume).toMatchObject({ tokens: 20_400, isCold: false });
});

test('a stopped run keeps the tokens it used, with no cost', async () => {
  const { db, cli, runner, agentId, taskId } = await setUp();
  const added = await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  cli.runs[0]?.write(turn('m1', { input_tokens: 15, cache_creation_input_tokens: 20_000 }));
  await eventually(
    async () => (await db.run.findUniqueOrThrow({ where: { id: added.id } })).sessionId !== null,
  );
  await runner.stop(added.id);
  await runner.idle();
  const stopped = await db.run.findUniqueOrThrow({ where: { id: added.id } });
  expect(stopped).toMatchObject({
    status: 'stopped',
    costUsd: null,
    usage: [{ model: MODEL, inputTokens: 15, cacheWriteTokens: 20_000, costUsd: null }],
  });
});

test('a run that fails after Claude is done keeps what it used, for the session’s next run', async () => {
  const { run } = await setUp(() => Promise.reject(new Error('Couldn’t save the messages.')));
  const failed = await run((write) => {
    write(
      turn('m1', { input_tokens: 15, output_tokens: 500, cache_creation_input_tokens: 20_000 }),
    );
    write(result(0.09, 15, 500, 0, 20_000));
  });
  expect(failed).toMatchObject({
    status: 'failed',
    error: 'Couldn’t save the messages.',
    costUsd: 0.09,
    cliTotals: { [MODEL]: { outputTokens: 500, costUsd: 0.09 } },
  });

  const next = await run((write) => {
    write(turn('m2', { input_tokens: 5, output_tokens: 100, cache_read_input_tokens: 20_400 }));
    write(result(0.11, 20, 600, 20_400, 20_000));
  });
  expect(next.costUsd).toBeCloseTo(0.02, 6);
});
