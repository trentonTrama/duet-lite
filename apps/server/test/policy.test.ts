// The drafts-only rules: which connector tools are blocked, and which may go out with approval. Every case of the
// old app's test/policy.test.js. Protected: a human reviews every change (CLAUDE.md).
import { expect, test } from 'vitest';
import { approvable, canonical, verdict } from '../src/runner/policy.ts';

const blocked: [string, boolean][] = [
  ['mcp__claude_ai_Slack__slack_send_message', true],
  ['mcp__slack__post_message', true],
  ['mcp__claude_ai_Atlassian__addCommentToJiraIssue', true],
  ['mcp__claude_ai_Atlassian__createJiraIssue', true],
  ['mcp__claude_ai_Atlassian__transitionJiraIssue', true],
  ['mcp__claude_ai_Gmail__send_message', false],
  ['mcp__gmail__reply', false],
  ['mcp__linear__create_issue', false],
  ['mcp__google_calendar__create_event', false],
  ['mcp__google_drive__share_file', false],
  ['mcp__notion__create_comment', false],
];

test.each(blocked)(
  'blocks %s, which sends, posts or changes shared records',
  (tool, canApprove) => {
    expect(verdict(tool)).toBeTruthy();
    expect(approvable(tool)).toBe(canApprove);
  },
);

test.each([
  'Bash',
  'Write',
  'WebFetch',
  'mcp__claude_ai_Slack__slack_read_channel',
  'mcp__claude_ai_Slack__slack_send_message_draft',
  'mcp__claude_ai_Gmail__create_draft',
  'mcp__claude_ai_Atlassian__getJiraIssue',
  'mcp__google_calendar__list_events',
])('allows %s: reads, drafts and tools that aren’t connectors', (tool) => {
  expect(verdict(tool)).toBeNull();
  expect(approvable(tool)).toBe(false);
});

test('canonical() ignores key order but not values', () => {
  expect(canonical({ a: 1, b: { c: [1, 2], d: null } })).toBe(
    canonical({ b: { d: null, c: [1, 2] }, a: 1 }),
  );
  expect(canonical({ text: 'hi' })).not.toBe(canonical({ text: 'hi ' }));
  expect(canonical({ a: [1, 2] })).not.toBe(canonical({ a: [2, 1] }));
  expect(canonical(undefined)).toBe('null');
});
