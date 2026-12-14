import type { Approval } from '@duet-lite/contract/types';
import { toolName } from './useApprovals.ts';

// Format characters (bidi overrides, zero-width spaces) change what text looks like without
// showing themselves, so a call could read differently from what it sends. Shown as escapes.
const formatCharacter = /\p{Cf}/gu;
export const reveal = (text: string) =>
  text.replace(
    formatCharacter,
    (c) => `\\u${(c.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`,
  );

/** `mcp__claude_ai_Atlassian__addCommentToJiraIssue` as lowercase words, as the policy reads it. */
const words = (tool: string) =>
  tool
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.toLowerCase());

/** The first of these fields that's text, as it would go out, hidden characters shown. */
function field(input: Approval['input'], ...names: string[]) {
  for (const name of names) {
    const value = input[name];
    if (typeof value === 'string' && value.trim()) return reveal(value.trim());
  }
  return null;
}

// A Slack channel's id, such as C024BE91L, is shown as it is; a name gets its `#`.
const channelName = (channel: string) =>
  channel.startsWith('#') || /^[CDG][A-Z0-9]{6,}$/.test(channel) ? channel : `#${channel}`;

/**
 * What the call does, in words: "Post in Slack #team-updates", "Comment on PROJ-12". Only a
 * heading: the full input is what the user approves, and it's shown when the card opens.
 */
export function callInWords({ tool, input }: Approval): string {
  const found = words(tool);
  const has = (...list: string[]) => list.some((word) => found.includes(word));
  if (has('slack')) {
    const channel = field(input, 'channel', 'channel_id', 'channelId');
    const where = channel ? ` ${channelName(channel)}` : '';
    if (has('reply')) return `Reply in Slack${where}`;
    if (has('schedule')) return `Schedule a Slack message${channel ? ` in${where}` : ''}`;
    return `Post in Slack${where}`;
  }
  const issue = field(input, 'issueIdOrKey', 'issueKey', 'issue_key', 'key');
  if (has('comment', 'comments'))
    return `Comment on ${issue ?? (has('confluence') ? 'a Confluence page' : 'a Jira issue')}`;
  if (has('confluence')) {
    const title = field(input, 'title');
    const named = title ? ` “${title}”` : '';
    return has('create') ? `Create a Confluence page${named}` : `Change a Confluence page${named}`;
  }
  if (has('create')) {
    const project = field(input, 'projectKey', 'project_key', 'project');
    return `Create a Jira issue${project ? ` in ${project}` : ''}`;
  }
  if (has('transition', 'move')) return `Move ${issue ?? 'a Jira issue'}`;
  if (has('edit', 'update', 'set', 'assign')) return `Change ${issue ?? 'a Jira issue'}`;
  return toolName(tool);
}
