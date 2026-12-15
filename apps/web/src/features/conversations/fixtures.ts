import type { Agent, Conversation, Message } from '@duet-lite/contract/types';

// Invented, like the spec's examples.
export const conversation = (over: Partial<Conversation> = {}): Conversation => ({
  id: 5,
  projectId: null,
  taskId: null,
  meetingId: null,
  title: 'Ideas for a spring event',
  agentIds: [1, 2],
  tags: [],
  isUnread: false,
  isArchived: false,
  blurb: 'We should run a spring event.',
  snippet: 'I added a task to find venues.',
  replyCount: 2,
  activeRunId: null,
  createdAt: '2026-12-11T09:04:00Z',
  updatedAt: '2026-12-11T09:04:00Z',
  lastMessageAt: '2026-12-11T09:04:00Z',
  ...over,
});

export const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 1,
  handle: 'claude',
  name: 'Claude',
  description: 'Does the work on tasks and meetings.',
  instructions: '',
  isEnabled: true,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  ...over,
});

export const message = (over: Partial<Message> = {}): Message => ({
  id: 101,
  conversationId: 5,
  author: 'user',
  agentId: null,
  runId: null,
  kind: 'message',
  title: null,
  body: 'What should we do first?',
  createdAt: '2026-12-11T09:00:00Z',
  ...over,
});
