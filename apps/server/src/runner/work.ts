// What a run of each kind does. The runner starts and watches Claude; the work says what to ask it and what to save
// when it's done. Task runs, conversation runs, schedules (#37) and meetings (#39) each register theirs.
import type { Run } from '@duet-lite/contract/types';
import type { Config } from '../config.ts';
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
}

/** The CLI's arguments for one call. */
export function cliArgs(config: Config, invocation: Invocation): string[] {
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
    '--append-system-prompt',
    invocation.systemPrompt,
  ];
  for (const folder of invocation.addDirs) args.push('--add-dir', folder);
  if (invocation.resumeSessionId) args.push('--resume', invocation.resumeSessionId);
  return args;
}
