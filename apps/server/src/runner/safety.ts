// What keeps every run drafts-only: three independent layers, so none relies on another.
// 1. The policy, at the end of the system prompt: Claude is told to draft, never send.
// 2. --disallowedTools: tools the policy blocks are taken away from Claude altogether. duet-lite learns them from
//    each run's tool list, so newly connected ones are picked up, and keeps them in BlockedTool.
// 3. The drafts-only hook (apps/server/hooks/drafts-only.mjs), asked before every connector call. It fails closed.
// Slack and Jira tools stay visible to Claude: the hook holds every call to them for the user's approval.
// Protected: a human reviews every change (CLAUDE.md).
import path from 'node:path';
import type { Database } from '../db/database.ts';
import { approvable, verdict } from './policy.ts';
import { template } from './prompts.ts';

const HOOK = path.resolve(import.meta.dirname, '../../hooks/drafts-only.mjs');

/** The policy, as Claude reads it at the end of its system prompt. Sent on every call: a resumed session forgets it. */
export function withPolicy(systemPrompt: string): string {
  const policy = template('policy/system');
  return systemPrompt ? `${systemPrompt}\n\n${policy}` : policy;
}

/** The CLI's --settings: the hook, and the CLI's own memory off. */
export function runSettings(): string {
  // Inside Electron, Node is the Electron binary, which acts as plain Node only with ELECTRON_RUN_AS_NODE. Set for
  // the hook alone: the run's own environment never has it.
  const node = `${process.versions.electron ? 'ELECTRON_RUN_AS_NODE=1 ' : ''}${shellQuote(process.execPath)}`;
  return JSON.stringify({
    // The CLI's auto-memory would compete with duet-lite's memory and swallow "remember this" into files the app
    // never shows. duet-lite's memory is the only one runs use.
    autoMemoryEnabled: false,
    hooks: {
      PreToolUse: [
        {
          matcher: 'mcp__.*',
          hooks: [{ type: 'command', command: `${node} ${shellQuote(HOOK)}` }],
        },
      ],
    },
  });
}

/** The tools to take away from Claude. Read through the policy again, in case it has changed since. */
export async function blockedTools(db: Database): Promise<string[]> {
  const rows = await db.blockedTool.findMany({ orderBy: { tool: 'asc' } });
  return rows.map((row) => row.tool).filter(isBlockedOutright);
}

/** Remembers the tools in a run's list that the policy blocks outright, for --disallowedTools from the next run on. */
export async function learnBlocked(db: Database, tools: string[]): Promise<void> {
  const wanted = [...new Set(tools.filter(isBlockedOutright))];
  if (wanted.length === 0) return;
  const rows = await db.blockedTool.findMany({
    where: { tool: { in: wanted } },
    select: { tool: true },
  });
  const known = new Set(rows.map((row) => row.tool));
  for (const tool of wanted.filter((name) => !known.has(name))) {
    // An upsert, since two runs starting together can both learn the same tool.
    await db.blockedTool.upsert({
      where: { tool },
      create: { tool, reason: verdict(tool) ?? '' },
      update: {},
    });
  }
}

const isBlockedOutright = (tool: string) => verdict(tool) !== null && !approvable(tool);

// Single quotes keep everything as it is, a space, `$` or backtick included; a quote in the path is closed, escaped
// and reopened.
const shellQuote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
