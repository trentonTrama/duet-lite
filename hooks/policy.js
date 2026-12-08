// Drafts-only policy shared by the PreToolUse hook and the server.
// verdict(toolName) -> reason string if the tool must be blocked, else null.

// Split "mcp__claude_ai_Atlassian__addCommentToJiraIssue" into lowercase words.
function tokens(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
}

const MESSAGING = ['slack', 'gmail', 'mail', 'email', 'outlook', 'teams', 'discord', 'message', 'messages', 'chat', 'sms'];
const SEND_VERBS = ['send', 'post', 'reply', 'forward', 'schedule', 'publish', 'broadcast', 'invite'];
const TRACKERS = ['jira', 'atlassian', 'confluence', 'linear', 'asana', 'issue', 'issues'];
const WRITE_VERBS = ['create', 'edit', 'update', 'transition', 'add', 'comment', 'delete', 'assign', 'log', 'move', 'close', 'resolve', 'set'];

export function verdict(name) {
  if (!name.startsWith('mcp__')) return null;
  const t = tokens(name);
  if (t.includes('draft') || t.includes('drafts')) return null;
  const has = (list) => list.some((w) => t.includes(w));
  if (has(MESSAGING) && has(SEND_VERBS)) return 'sends a message';
  if (has(TRACKERS) && has(WRITE_VERBS)) return 'changes a shared tracker';
  if (has(['comment', 'comments']) && has(['create', 'add', 'update', 'edit', 'set', 'delete'])) return 'posts a comment others see';
  if (has(['event', 'events']) && has(['create', 'update', 'delete', 'respond', 'cancel'])) return 'sends calendar invites/updates';
  if (has(['share'])) return 'shares with other people';
  return null;
}

// Blocked tools the user may approve one call at a time: Slack and Jira/Atlassian. Everything else the
// policy blocks (email, calendar, shares, ...) stays drafts-only.
const APPROVABLE = ['slack', 'jira', 'atlassian', 'confluence'];
export function approvable(name) {
  return !!verdict(name) && tokens(name).some((t) => APPROVABLE.includes(t));
}

// Stable JSON (sorted keys) so an approval matches the exact same call however its keys are ordered.
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
