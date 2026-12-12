// The drafts-only rules, ported word for word from the old app's hooks/policy.js: which connector tools would send,
// post or change something other people see, and which of those the user may approve one call at a time.
// Protected: a human reviews every change (CLAUDE.md).

/** Splits "mcp__claude_ai_Atlassian__addCommentToJiraIssue" into lowercase words. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

const MESSAGING = [
  'slack',
  'gmail',
  'mail',
  'email',
  'outlook',
  'teams',
  'discord',
  'message',
  'messages',
  'chat',
  'sms',
];
const SEND_VERBS = [
  'send',
  'post',
  'reply',
  'forward',
  'schedule',
  'publish',
  'broadcast',
  'invite',
];
const TRACKERS = ['jira', 'atlassian', 'confluence', 'linear', 'asana', 'issue', 'issues'];
const WRITE_VERBS = [
  'create',
  'edit',
  'update',
  'transition',
  'add',
  'comment',
  'delete',
  'assign',
  'log',
  'move',
  'close',
  'resolve',
  'set',
];

/** Why a tool must be blocked, or null if it may run. Only connector (`mcp__`) tools are ever blocked. */
export function verdict(tool: string): string | null {
  if (!tool.startsWith('mcp__')) return null;
  const found = words(tool);
  if (found.includes('draft') || found.includes('drafts')) return null;
  const has = (list: string[]) => list.some((word) => found.includes(word));
  if (has(MESSAGING) && has(SEND_VERBS)) return 'sends a message';
  if (has(TRACKERS) && has(WRITE_VERBS)) return 'changes a shared tracker';
  if (has(['comment', 'comments']) && has(['create', 'add', 'update', 'edit', 'set', 'delete']))
    return 'posts a comment others see';
  if (has(['event', 'events']) && has(['create', 'update', 'delete', 'respond', 'cancel']))
    return 'sends calendar invites/updates';
  if (has(['share'])) return 'shares with other people';
  return null;
}

// Blocked tools the user may approve one call at a time: Slack and Jira/Atlassian. Everything else the policy
// blocks (email, calendar, shares, ...) stays drafts-only.
const APPROVABLE = ['slack', 'jira', 'atlassian', 'confluence'];

export function approvable(tool: string): boolean {
  return verdict(tool) !== null && words(tool).some((word) => APPROVABLE.includes(word));
}

/** Stable JSON (sorted keys), so an approval matches the exact same call however its keys are ordered. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
