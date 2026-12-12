// What a run of each kind does. The runner starts and watches Claude; the work says what to ask it and what to save
// when it's done. Task runs, conversation runs, schedules (#37) and meetings (#39) each register theirs.
import type { Run } from '@duet-lite/contract/types';
import type { Config } from '../config.ts';
import { runSettings, withPolicy } from './safety.ts';
import type { Outcome } from './stream.ts';

/** One call to the `claude` CLI. */
export interface Invocation {
  prompt: string;
  /** Added to Claude's system prompt. Sent on every call, since a resumed session doesn't keep it. */
  systemPrompt: string;
  /** Where Claude works. */
  cwd: string;
  /** The session to carry on, or null for a new one. */
  resumeSessionId: string | null;
  /** More folders Claude may read and write. */
  addDirs: string[];
  /** What the app shows while it starts, such as "Planning…". */
  activity: string;
}

export interface RunWork {
  /** What to send Claude. Throwing fails the run with that message. */
  prepare(run: Run): Promise<Invocation>;
  /** Saves what came of a run that wasn't stopped, before it's marked done or failed. */
  finish?(run: Run, outcome: Outcome): Promise<void>;
  /**
   * Once the run has ended, however it ended: done, failed, stopped (even before it started) or interrupted by
   * duet-lite quitting. Its token no longer works by then.
   */
  ended?(run: Run): Promise<void>;
}

/**
 * The CLI's arguments for one call, with all three drafts-only layers (safety.ts): the policy in the system prompt,
 * the hook in the settings, and `blockedTools` taken away. Protected: a human reviews every change (CLAUDE.md).
 */
export function cliArgs(config: Config, invocation: Invocation, blockedTools: string[]): string[] {
  const args = [
    '-p',
    invocation.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    config.permissionMode,
    // A run has no one to ask, so a tool that would need a yes is refused instead of waiting forever.
    '--permission-prompts',
    'none',
    '--settings',
    runSettings(),
    '--append-system-prompt',
    withPolicy(invocation.systemPrompt),
  ];
  for (const folder of invocation.addDirs) args.push('--add-dir', folder);
  if (invocation.resumeSessionId) args.push('--resume', invocation.resumeSessionId);
  // A flag that takes any number of values: last, so it can't swallow the arguments after it.
  if (blockedTools.length > 0) args.push('--disallowedTools', ...blockedTools);
  return args;
}
