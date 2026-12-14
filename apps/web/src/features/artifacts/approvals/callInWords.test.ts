import type { Approval } from '@duet-lite/contract/types';
import { describe, expect, it } from 'vitest';
import { callInWords } from './callInWords.ts';

const approval = (tool: string, input: Approval['input']): Approval => ({
  id: 1,
  runId: 95,
  taskId: null,
  meetingId: null,
  conversationId: 5,
  sentByRunId: null,
  tool,
  input,
  reason: '',
  status: 'pending',
  note: null,
  createdAt: '2026-12-11T09:01:00Z',
  decidedAt: null,
  sentAt: null,
});

describe('a call, in words', () => {
  it.each([
    ['mcp__slack__send_message', { channel: 'team-updates' }, 'Post in Slack #team-updates'],
    [
      'mcp__claude_ai_Slack__slack_send_message',
      { channel_id: 'C024BE91L' },
      'Post in Slack C024BE91L',
    ],
    ['mcp__slack__reply_to_thread', { channel: '#ops' }, 'Reply in Slack #ops'],
    [
      'mcp__claude_ai_Atlassian__addCommentToJiraIssue',
      { issueIdOrKey: 'PROJ-12' },
      'Comment on PROJ-12',
    ],
    [
      'mcp__claude_ai_Atlassian__createJiraIssue',
      { projectKey: 'PROJ' },
      'Create a Jira issue in PROJ',
    ],
    ['mcp__claude_ai_Atlassian__transitionJiraIssue', { issueIdOrKey: 'PROJ-3' }, 'Move PROJ-3'],
    [
      'mcp__claude_ai_Atlassian__createConfluencePage',
      { title: 'Spring plan' },
      'Create a Confluence page “Spring plan”',
    ],
    ['mcp__jira__frobnicate', {}, 'jira · frobnicate'],
  ])('%s', (tool, input, words) => {
    expect(callInWords(approval(tool, input))).toBe(words);
  });

  it('shows characters that hide or reorder text as escapes', () => {
    expect(callInWords(approval('mcp__slack__send_message', { channel: 'ops\u202Eevil' }))).toBe(
      'Post in Slack #ops\\u202eevil',
    );
  });
});
