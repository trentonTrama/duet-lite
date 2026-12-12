import type { Conversation } from '@duet-lite/contract/types';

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
  snippet: 'I added a task to find venues.',
  activeRunId: null,
  createdAt: '2026-12-11T09:04:00Z',
  updatedAt: '2026-12-11T09:04:00Z',
  lastMessageAt: '2026-12-11T09:04:00Z',
  ...over,
});
