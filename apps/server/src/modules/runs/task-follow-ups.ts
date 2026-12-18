// What happens around a TODO's own work: naming one added without a title, lessons once it's done, and telling
// the TODO it's inside when it's done, so that TODO's plan hears about it.
import { tmpdir } from 'node:os';
import type { Run } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import type { ClaudeCli } from '../../runner/cli.ts';
import type { Runner, RunQueue } from '../../runner/runner.ts';
import { blockedTools, runSettings, withPolicy } from '../../runner/safety.ts';
import { StreamReader } from '../../runner/stream.ts';
import { recordQuickCall, type QuickCallKind } from '../spend/quick-calls.ts';
import * as prompts from '../../runner/task-prompts.ts';
import { agentsRepository } from '../conversations/agents.repository.ts';
import { findTask, infoOf, type TaskRow } from './task-context.ts';
import type { TaskRunTools } from './task-run-kinds.ts';

/** A title is one quick call; past this, the task keeps the title it has. */
const TITLE_TIMEOUT_MS = 30_000;
const TITLE_LENGTH = 120;

/** What these use of TaskRuns, past what the other kinds do. */
export interface FollowUpTools extends TaskRunTools {
  write(by: 'system', conversationId: number, kind: 'status', body: string): Promise<void>;
  mainConversation(task: TaskRow, agentId: number): Promise<number>;
}

/**
 * Names a task added without a title, from its description: one quick call with no tools, no session and no
 * project or memory, as the old app made. It still gets all three drafts-only layers, as every call to Claude
 * does. The user's own title, if they gave one meanwhile, stays.
 */
export async function nameTask(
  config: Config,
  db: Database,
  events: Events,
  cli: ClaudeCli,
  task: TaskRow,
): Promise<void> {
  // Named or not, naming ends: a call that fails mustn't leave the task "being named" for good.
  const prompt = prompts.titlePrompt(task.description);
  const title = await quickTitle(config, db, cli, prompt, 'task-title').catch((error: unknown) => {
    process.stderr.write(`Couldn't name task ${task.id}: ${String(error)}\n`);
    return '';
  });
  await events.afterSave(
    async () => {
      if (title) {
        await db.task.updateMany({
          where: { id: task.id, isTitlePending: true, title: task.title },
          data: { title, isTitlePending: false },
        });
      }
      return db.task.updateMany({ where: { id: task.id }, data: { isTitlePending: false } });
    },
    () => [changed({ change: 'updated', resource: 'task', id: task.id, taskId: task.id })],
  );
}

/**
 * Tasks still waiting for a name when duet-lite last stopped: naming happens in memory, so nothing will name them
 * now. They keep the title they have. Before the server listens, so no event is needed.
 */
export async function endNamingLeftOver(db: Database): Promise<void> {
  await db.task.updateMany({ where: { isTitlePending: true }, data: { isTitlePending: false } });
}

/**
 * A title from one quick call: no tools, no session, no project or memory, and all three drafts-only layers. Empty
 * if Claude fails, or answers with something that isn't one short line.
 */
export async function quickTitle(
  config: Config,
  db: Database,
  cli: ClaudeCli,
  prompt: string,
  kind: QuickCallKind,
) {
  const claude = cli.start({
    args: [
      '-p',
      prompt,
      '--model',
      'haiku',
      '--output-format',
      'stream-json',
      '--verbose',
      '--strict-mcp-config',
      '--tools',
      '',
      '--disable-slash-commands',
      '--no-session-persistence',
      '--setting-sources',
      '',
      '--settings',
      runSettings(),
      '--append-system-prompt',
      withPolicy(''),
      ...withBlocked(await blockedTools(db)),
    ],
    cwd: tmpdir(),
    // No run token: naming has no business with duet-lite's API.
    env: config.claudeEnv,
  });
  const timer = setTimeout(() => {
    claude.stop();
  }, TITLE_TIMEOUT_MS);
  const reader = new StreamReader();
  try {
    for await (const line of claude.lines) reader.read(line);
  } finally {
    clearTimeout(timer);
  }
  const outcome = reader.finish(await claude.exited, claude.stderr());
  await recordQuickCall(db, kind, outcome);
  return outcome.isError ? '' : titleIn(outcome.text);
}

function titleIn(text: string): string {
  const line = (text.split('\n')[0] ?? '').replace(/^["'“‘*]+|["'”’*.]+$/g, '').trim();
  return line.length <= TITLE_LENGTH ? line : '';
}

const withBlocked = (tools: string[]) => (tools.length > 0 ? ['--disallowedTools', ...tools] : []);

/** Lessons need something to learn from: a session Claude worked in on this TODO. */
export async function checkLessons(db: Database, taskId: number): Promise<void> {
  const worked = await db.run.count({ where: { taskId, sessionId: { not: null } } });
  if (worked === 0) {
    throw new ApiError(
      400,
      'bad_request',
      'Claude hasn’t worked on this TODO: there’s nothing to learn from.',
    );
  }
}

export function registerLessons(runner: Runner, db: Database, tools: TaskRunTools): void {
  runner.register('lessons', {
    prepare: (run) =>
      tools.invoke(run, 'Writing lessons learned…', async (task, session) =>
        prompts.lessonsPrompt(
          infoOf(task),
          session.sessionId !== null,
          await wrapUpOf(db, task.id),
        ),
      ),
    // One message, as the old app's lessons were never split into threads.
    finish: (run, outcome) => tools.post(run, outcome, { split: false }),
  });
}

/** The user's wrap-up notes on a TODO, oldest first. */
async function wrapUpOf(db: Database, taskId: number): Promise<string> {
  const notes = await db.message.findMany({
    where: { kind: 'wrap-up', author: 'user', conversation: { taskId } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { body: true },
  });
  return notes.map((note) => note.body.trim()).join('\n\n');
}

/**
 * A TODO inside another is done: a note in the other's conversation, and Claude updates its plan and does what
 * that unblocks, as the old app did. Not for a TODO with Claude off, or one that's closed.
 */
export async function tellParent(
  db: Database,
  queue: RunQueue,
  tools: FollowUpTools,
  taskId: number,
): Promise<Run | null> {
  const child = await findTask(db, taskId);
  const parent = child?.parentId == null ? null : await findTask(db, child.parentId);
  if (!child || !parent?.isClaudeEnabled || !infoOf(parent).isTodo) return null;
  if (parent.status === 'done' || parent.status === 'dismissed') return null;
  const notes = await wrapUpOf(db, child.id);
  const hasPlan = (await db.planStep.count({ where: { taskId: parent.id } })) > 0;
  const agentId = await agentsRepository(db).claudeId();
  const conversationId = await tools.mainConversation(parent, agentId);
  const head = `✓ **Sub-TODO done:** #${child.id} ${child.title}`;
  await tools.write('system', conversationId, 'status', notes ? `${head}\n\n${notes}` : head);
  return queue.add({
    agentId,
    kind: 'reply',
    taskId: parent.id,
    conversationId,
    trigger: 'system',
    instructions: prompts.parentDonePrompt(child, notes, hasPlan),
  });
}
