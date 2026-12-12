// What keeps every run drafts-only: the policy in its system prompt, the hook in its settings, and blocked tools
// taken away, learned from the runs before. Protected: a human reviews every change (CLAUDE.md).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { Tokens } from '../src/http/tokens.ts';
import { Runner } from '../src/runner/runner.ts';
import { blockedTools, learnBlocked, runSettings, withPolicy } from '../src/runner/safety.ts';
import { RecordingEvents, eventually, runnerDatabase, scriptedCli } from './runner-helpers.ts';

const GMAIL_SEND = 'mcp__claude_ai_Gmail__send_message';
const SLACK_SEND = 'mcp__claude_ai_Slack__slack_send_message';

test('ends every system prompt with the policy, word for word', () => {
  const policy = readFileSync(
    path.resolve(import.meta.dirname, '../prompts/policy/system.md'),
    'utf8',
  );
  expect(withPolicy('You are helping with a TODO.')).toBe(
    `You are helping with a TODO.\n\n${policy.trimEnd()}`,
  );
  expect(withPolicy('')).toBe(policy.trimEnd());
  // The old app's policy, unchanged: prompts are code.
  expect(policy).toBe(
    readFileSync(path.resolve(import.meta.dirname, '../../../claude-policy.md'), 'utf8'),
  );
});

test('puts the hook before every connector call, and turns the CLI’s own memory off', () => {
  const settings = JSON.parse(runSettings()) as {
    autoMemoryEnabled: boolean;
    hooks: { PreToolUse: { matcher: string; hooks: { type: string; command: string }[] }[] };
  };
  expect(settings.autoMemoryEnabled).toBe(false);
  expect(settings.hooks.PreToolUse).toHaveLength(1);
  const [hook] = settings.hooks.PreToolUse;
  expect(hook?.matcher).toBe('mcp__.*');
  const hookPath = path.resolve(import.meta.dirname, '../hooks/drafts-only.mjs');
  expect(hook?.hooks).toEqual([
    { type: 'command', command: `'${process.execPath}' '${hookPath}'` },
  ]);
});

test('learns the tools to take away, and never one the user may approve', async () => {
  const { db } = await runnerDatabase();
  await learnBlocked(db, [
    GMAIL_SEND,
    SLACK_SEND,
    'mcp__claude_ai_Gmail__create_draft',
    'Bash',
    GMAIL_SEND,
  ]);
  await learnBlocked(db, [GMAIL_SEND, 'mcp__google_drive__share_file']);
  expect(await blockedTools(db)).toEqual([GMAIL_SEND, 'mcp__google_drive__share_file']);
  expect(await db.blockedTool.findUnique({ where: { tool: GMAIL_SEND } })).toMatchObject({
    reason: 'sends a message',
  });
  // One saved before the policy changed is read through it again.
  await db.blockedTool.create({ data: { tool: SLACK_SEND } });
  expect(await blockedTools(db)).not.toContain(SLACK_SEND);
});

test('takes away from each run the tools the runs before it were offered', async () => {
  const { config, db, agentId, task, folder } = await runnerDatabase();
  const cli = scriptedCli();
  const runner = new Runner({
    config,
    db,
    tokens: new Tokens(),
    events: new RecordingEvents(),
    cli,
  });
  const work = {
    prepare: () =>
      Promise.resolve({
        prompt: 'Find three venues for the offsite.',
        systemPrompt: '',
        cwd: folder,
        resumeSessionId: null,
        addDirs: [],
        activity: 'Planning…',
      }),
  };
  runner.register('plan', work);
  const { id: taskId } = await task('Book the offsite venue');
  await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(1);
  expect(cli.runs[0]?.options.args).not.toContain('--disallowedTools');
  cli.runs[0]?.write({
    type: 'system',
    subtype: 'init',
    session_id: 'sess-1',
    tools: ['Read', GMAIL_SEND, SLACK_SEND],
  });
  cli.runs[0]?.succeed();
  await eventually(async () => (await blockedTools(db)).length > 0);
  await runner.idle();

  await runner.add({ agentId, kind: 'plan', taskId });
  await cli.started(2);
  const args = cli.runs[1]?.options.args ?? [];
  expect(args.slice(-2)).toEqual(['--disallowedTools', GMAIL_SEND]);
  expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(withPolicy(''));
  cli.runs[1]?.succeed();
  await runner.idle();
});
