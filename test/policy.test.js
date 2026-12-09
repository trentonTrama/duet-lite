// The drafts-only rules (hooks/policy.js): which MCP tools are blocked, and which may go out with approval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict, approvable, canonical } from '../hooks/policy.js';

const blocked = [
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

test('blocks tools that send, post or change shared records', () => {
  for (const [tool, canApprove] of blocked) {
    assert.ok(verdict(tool), `${tool} should be blocked`);
    assert.equal(approvable(tool), canApprove, `${tool} approvable`);
  }
});

test('allows reads, drafts and non-MCP tools', () => {
  for (const tool of [
    'Bash', 'Write', 'WebFetch',
    'mcp__claude_ai_Slack__slack_read_channel',
    'mcp__claude_ai_Slack__slack_send_message_draft',
    'mcp__claude_ai_Gmail__create_draft',
    'mcp__claude_ai_Atlassian__getJiraIssue',
    'mcp__google_calendar__list_events',
  ]) {
    assert.equal(verdict(tool), null, `${tool} should be allowed`);
    assert.equal(approvable(tool), false);
  }
});

test('canonical() ignores key order but not values', () => {
  assert.equal(canonical({ a: 1, b: { c: [1, 2], d: null } }), canonical({ b: { d: null, c: [1, 2] }, a: 1 }));
  assert.notEqual(canonical({ text: 'hi' }), canonical({ text: 'hi ' }));
  assert.notEqual(canonical({ a: [1, 2] }), canonical({ a: [2, 1] }));
  assert.equal(canonical(undefined), 'null');
});
